// ─────────────────────────────────────────────────────────────
// ayudas.js — carga una extensión en un cajón aislado y le da HTTP falso.
//
// Por qué existe: `checkAvailability` elige la canción que se baja. Si vuelve a
// elegir por texto en vez de por identidad, la app baja otra grabación y no hay
// nada en la suite que lo note. Estos tests cargan el index.js real (el mismo
// que se empaqueta en el .bitly-ext) y le sirven respuestas de API fijas.
//
// Se ejecuta con `node --test test` y no tiene dependencias.
// ─────────────────────────────────────────────────────────────

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const RAIZ = path.join(__dirname, "..", "extensions");

function registroNulo() {
  const llamadas = [];
  const fn = (nombre) => (...args) => {
    llamadas.push({ nombre, args });
    return null;
  };
  return {
    llamadas,
    log: { info: fn("info"), debug: fn("debug"), warn: fn("warn"), error: fn("error"), trace: fn("trace") },
  };
}

/// Comparador de textos del runtime (`matching.*`), con la misma idea: sin
/// acentos, sin puntuación y midiendo cuántas palabras coinciden.
function comparadorDeTextos() {
  const normalizar = (texto) =>
    String(texto || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

  const comparar = (a, b) => {
    const uno = normalizar(a);
    const otro = normalizar(b);
    if (!uno || !otro) return 0;
    if (uno === otro) return 1;
    const palabrasUno = uno.split(" ");
    const palabrasOtro = otro.split(" ");
    let comunes = 0;
    for (const palabra of palabrasUno) {
      if (palabrasOtro.includes(palabra)) comunes++;
    }
    return comunes / Math.max(palabrasUno.length, palabrasOtro.length);
  };

  /// Cercanía de duraciones: 1 si son casi iguales, 0 si difieren de más.
  const compararDuracion = (esperada, encontrada) => {
    const uno = Number(esperada || 0);
    const otro = Number(encontrada || 0);
    if (!uno || !otro) return 0;
    const desvio = Math.abs(uno - otro) / 1000;
    const tolerancia = Math.max(3, (uno / 1000) * 0.02);
    return desvio <= tolerancia ? 1 - desvio / (tolerancia * 4) : 0;
  };

  return { normalizeString: normalizar, compareStrings: comparar, compareDuration: compararDuracion };
}

/// Utilidades que algunas extensiones esperan del runtime (`utils.*`).
function utilidadesFalsas() {
  return {
    randomUserAgent: () => "test-agent",
    generateRandomUserAgent: () => "test-agent",
    sleep: () => {},
    delay: () => {},
    isDownloadCancelled: () => false,
    formatDuration: (ms) => String(ms),
    getTimezone: () => "UTC",
  };
}

/**
 * Carga `extensions/<carpeta>/index.js` y devuelve el objeto que pasó a
 * `registerExtension`, más lo necesario para mirar qué se pidió por HTTP.
 *
 * `respuestas` es una función `(url, opciones) => respuesta` donde la respuesta
 * es `{statusCode, body, ok, json}`; si devuelve `undefined` la petición falla
 * como una red caída.
 */
function cargarExtension(carpeta, respuestas) {
  const archivo = path.join(RAIZ, carpeta, "index.js");
  const fuente = fs.readFileSync(archivo, "utf8");
  const { log, llamadas } = registroNulo();
  const peticiones = [];
  let api = null;

  const responder = (url, opciones) => {
    peticiones.push({ url: String(url), opciones: opciones || {} });
    const r = respuestas ? respuestas(String(url), opciones || {}) : undefined;
    if (!r) return undefined;
    const cuerpo = typeof r.body === "string" ? r.body : JSON.stringify(r.body ?? {});
    return {
      statusCode: r.statusCode ?? 200,
      status: r.statusCode ?? 200,
      body: cuerpo,
      ok: (r.statusCode ?? 200) >= 200 && (r.statusCode ?? 200) < 300,
      headers: r.headers ?? {},
      text: () => cuerpo,
      json: () => JSON.parse(cuerpo),
    };
  };

  const ctx = {
    // Runtimes de la app
    log,
    registerExtension: (valor) => {
      api = valor;
    },
    utils: utilidadesFalsas(),
    matching: comparadorDeTextos(),
    http: {
      get: (url, headers) => responder(url, { headers, method: "GET" }),
      post: (url, cuerpo, headers) => responder(url, { headers, method: "POST", body: cuerpo }),
    },
    gobackend: {
      getLocalTime: () => ({ timezone: "UTC", offsetMinutes: 0 }),
      getConfig: () => ({}),
      setConfig: () => {},
      getDownloadDir: () => "/tmp",
    },
    // Red genérica
    fetch: responder,
    gorequest: { get: (url) => responder(url, {}), post: (url, b) => responder(url, { body: b }) },
    // JavaScript que la app ya tiene
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    console,
    Buffer,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    atob: (s) => Buffer.from(s, "base64").toString("binary"),
    btoa: (s) => Buffer.from(s, "binary").toString("base64"),
    // Con `vm` cada cajón trae sus propios objetos intrínsecos: nada más hace falta.
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fuente, ctx, { filename: archivo });

  if (!api) throw new Error(`la extensión ${carpeta} no llamó a registerExtension`);

  return {
    api,
    /// Las funciones de la extensión también viven en el cajón: así se pueden
    /// probar las de selección sin exportarlas solo para el test.
    interno: ctx,
    peticiones,
    log: llamadas,
    urls: () => peticiones.map((p) => p.url),
  };
}

module.exports = { cargarExtension };
