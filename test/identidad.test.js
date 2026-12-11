// ─────────────────────────────────────────────────────────────
// identidad.test.js — la canción que se baja es la que se pidió.
//
// El bug que motivó estos tests: `checkAvailability` recibía el ISRC, lo
// ignoraba y devolvía el primer resultado de una búsqueda por texto. Resultado:
// directos, covers y el homónimo de otro artista. Acá se fija la regla que lo
// reemplazó, extensión por extensión.
//
// Se ejecuta con `node --test test`.
// ─────────────────────────────────────────────────────────────

const test = require("node:test");
const assert = require("node:assert");
const { cargarExtension } = require("./ayudas");

// ── YouTube Music ────────────────────────────────────────────

test("YouTube Music: elige el tema de estudio aunque el directo salga primero", () => {
  const { interno } = cargarExtension("ytmusic-spotiflac-extracted");
  const encontrado = interno.elegirPorIdentidad(
    [
      { id: "directo", name: "Havana (Live)", artists: "Camila Cabello", duration_ms: 9 * 60 * 1000, item_type: "track" },
      { id: "estudio", name: "Havana", artists: "Camila Cabello", duration_ms: 3 * 60 * 1000 + 37 * 1000, item_type: "track" },
    ],
    "Havana",
    "Camila Cabello",
    (3 * 60 + 37) * 1000
  );
  assert.equal(encontrado && encontrado.id, "estudio");
});

test("YouTube Music: un cover de otro artista no es la canción pedida", () => {
  const { interno } = cargarExtension("ytmusic-spotiflac-extracted");
  const encontrado = interno.elegirPorIdentidad(
    [{ id: "cover", name: "Havana", artists: "Otro Artista Cualquiera" }],
    "Havana",
    "Camila Cabello",
    0
  );
  assert.equal(encontrado, null, "sin el artista pedido no hay canción");
});

test("YouTube Music: un álbum o una lista nunca se bajan como pista", () => {
  const { interno } = cargarExtension("ytmusic-spotiflac-extracted");
  const encontrado = interno.elegirPorIdentidad(
    [
      { id: "album", name: "Havana", artists: "Camila Cabello", item_type: "album" },
      { id: "playlist", name: "Havana", artists: "Camila Cabello", item_type: "playlist" },
    ],
    "Havana",
    "Camila Cabello",
    0
  );
  assert.equal(encontrado, null);
});

test("YouTube Music: si se pidió el remix, el remix sí es válido", () => {
  const { interno } = cargarExtension("ytmusic-spotiflac-extracted");
  const encontrado = interno.elegirPorIdentidad(
    [
      { id: "original", name: "Tití Me Preguntó", artists: "Bad Bunny", duration_ms: 4 * 60 * 1000, item_type: "track" },
      { id: "remix", name: "Tití Me Preguntó (Remix)", artists: "Bad Bunny", duration_ms: 4 * 60 * 1000, item_type: "track" },
    ],
    "Tití Me Preguntó (Remix)",
    "Bad Bunny",
    4 * 60 * 1000
  );
  assert.equal(encontrado && encontrado.id, "remix");
});

test("YouTube Music: un título de una sola palabra corta también se resuelve", () => {
  const { interno } = cargarExtension("ytmusic-spotiflac-extracted");
  const encontrado = interno.elegirPorIdentidad(
    [{ id: "go", name: "Go", artists: "The Chemical Brothers", duration_ms: 250000, item_type: "track" }],
    "Go",
    "The Chemical Brothers",
    250000
  );
  assert.equal(encontrado && encontrado.id, "go");
});

test("YouTube Music: si solo hay una versión extendida, no se baja", () => {
  const { interno } = cargarExtension("ytmusic-spotiflac-extracted");
  const encontrado = interno.elegirPorIdentidad(
    // No dice «live» ni «remix»: solo la duración delata que no es la de estudio.
    [{ id: "larga", name: "Havana (Extended Version)", artists: "Camila Cabello", duration_ms: 9 * 60 * 1000, item_type: "track" }],
    "Havana",
    "Camila Cabello",
    217000
  );
  assert.equal(encontrado, null);
});

test("YouTube Music: un tema homónimo de otro artista no se elige", () => {
  const { interno } = cargarExtension("ytmusic-spotiflac-extracted");
  const encontrado = interno.elegirPorIdentidad(
    [
      { id: "ajeno", name: "Hello", artists: "Adele", duration_ms: 295000, item_type: "track" },
      { id: "pedido", name: "Hello", artists: "Lionel Richie", duration_ms: 250000, item_type: "track" },
    ],
    "Hello",
    "Lionel Richie",
    250000
  );
  assert.equal(encontrado && encontrado.id, "pedido");
});

test("YouTube Music: checkAvailability usa la elección por identidad", () => {
  const { api, interno } = cargarExtension("ytmusic-spotiflac-extracted", () => ({ statusCode: 200, body: {} }));
  interno.performSearchSync = () => [
    { id: "directo", name: "Havana (Live)", artists: "Camila Cabello", duration_ms: 540000, item_type: "track" },
    { id: "estudio", name: "Havana", artists: "Camila Cabello", duration_ms: 217000, item_type: "track" },
  ];
  assert.deepEqual(api.checkAvailability("USUM71703861", "Havana", "Camila Cabello", { duration_ms: 217000 }), {
    available: true,
    track_id: "estudio",
  });
});

test("YouTube Music: si nada coincide responde que no, no baja la primera", () => {
  const { api, interno } = cargarExtension("ytmusic-spotiflac-extracted", () => ({ statusCode: 200, body: {} }));
  interno.performSearchSync = () => [
    { id: "album", name: "Havana", artists: "Camila Cabello", item_type: "album" },
    { id: "otro", name: "Havana", artists: "Otro Artista Cualquiera", item_type: "track" },
  ];
  const r = api.checkAvailability("USUM71703861", "Havana", "Camila Cabello", { duration_ms: 217000 });
  assert.equal(r.available, false);
  assert.equal(r.track_id, undefined);
});

// ── Deezer ───────────────────────────────────────────────────

/// Deezer responde el ISRC exacto en `/track/isrc:`; si no lo tiene, cae en la
/// búsqueda por texto, que es donde entraban los directos.
function deezerCon(album) {
  return cargarExtension("deezer-extracted", (url) => {
    if (url.includes("/track/isrc:")) {
      return { statusCode: 404, body: { error: { message: "no data" } } };
    }
    if (url.includes("/search")) {
      return { statusCode: 200, body: { data: album } };
    }
    return { statusCode: 404, body: {} };
  });
}

test("Deezer: el ISRC exacto gana y no se busca por texto", () => {
  const { api, urls } = cargarExtension("deezer-extracted", (url) =>
    url.includes("/track/isrc:USUM71703861")
      ? { statusCode: 200, body: { id: 424242 } }
      : { statusCode: 404, body: {} }
  );
  const r = api.checkAvailability("USUM71703861", "Havana", "Camila Cabello", { duration_ms: 217000 });
  assert.deepEqual(r, { available: true, track_id: "424242" });
  assert.ok(!urls().some((u) => u.includes("/search")), "no hacía falta buscar por texto");
});

test("Deezer: el respaldo descarta el directo por duración", () => {
  const { api } = deezerCon([
    { id: 1, title: "Havana (Live)", artist: { name: "Camila Cabello" }, duration: 540 },
    { id: 2, title: "Havana", artist: { name: "Camila Cabello" }, duration: 217 },
  ]);
  const r = api.checkAvailability("USUM71703861", "Havana", "Camila Cabello", { duration_ms: 217000 });
  assert.equal(r.available, true);
  assert.equal(r.track_id, "2");
});

test("Deezer: una versión mucho más larga no se toma por la pedida", () => {
  // Título idéntico: lo único que distingue es la duración.
  const { api } = deezerCon([
    { id: 9, title: "Havana", artist: { name: "Camila Cabello" }, duration: 540 },
  ]);
  const r = api.checkAvailability("USUM71703861", "Havana", "Camila Cabello", { duration_ms: 217000 });
  assert.equal(r.available, false);
});

test("Deezer: si solo hay un remix no pedido, no hay canción", () => {
  const { api } = deezerCon([
    { id: 7, title: "Havana (Remix)", artist: { name: "Camila Cabello" }, duration: 217 },
  ]);
  const r = api.checkAvailability("USUM71703861", "Havana", "Camila Cabello", { duration_ms: 217000 });
  assert.equal(r.available, false);
});

// ── Apple Music ──────────────────────────────────────────────

test("Apple Music: el ISRC exacto puntúa alto y una versión larga no", () => {
  const { interno } = cargarExtension("apple-music-check");
  const puntos = (song) => interno.scoreAppleSearchSong(song, "Havana", "Camila Cabello", "USUM71703861", 217000);
  const conIsrc = (ms) => ({ attributes: { isrc: "USUM71703861", name: "Havana", artistName: "Camila Cabello", durationInMillis: ms } });

  assert.ok(puntos(conIsrc(217000)) >= 100);
  assert.equal(puntos({ attributes: { name: "Havana", artistName: "Camila Cabello", durationInMillis: 540000 } }), -1);
  assert.ok(puntos({ attributes: { name: "Havana", artistName: "Camila Cabello", durationInMillis: 218000 } }) > 0);
});

test("Apple Music: un directo no pedido se descarta aunque no haya ISRC", () => {
  const { interno } = cargarExtension("apple-music-check");
  const puntos = interno.scoreAppleSearchSong(
    { attributes: { name: "Havana (Live)", artistName: "Camila Cabello", durationInMillis: 217000 } },
    "Havana",
    "Camila Cabello",
    "",
    217000
  );
  assert.equal(puntos, -1);
});

// ── Amazon ───────────────────────────────────────────────────

test("Amazon: con ISRC disponible, no manda a la edición del id de Spotify", () => {
  const ASIN_ISRC = "B0ISRCM001";
  const ASIN_SPOTIFY = "B0SPOTF001";
  const { api, urls } = cargarExtension("amazon-extracted", (url) => {
    if (url.includes("isrc=")) {
      return { statusCode: 200, body: { linksByPlatform: { amazonMusic: { url: `https://music.amazon.com/tracks/${ASIN_ISRC}` } } } };
    }
    return { statusCode: 200, body: { linksByPlatform: { amazonMusic: { url: `https://music.amazon.com/tracks/${ASIN_SPOTIFY}` } } } };
  });

  const r = api.checkAvailability("USUM71703861", "Havana", "Camila Cabello", { spotify_id: "0ofHAoxe9vBkTCp2UQIavz" });
  assert.equal(r.track_id, ASIN_ISRC);
  assert.ok(urls().some((u) => u.includes("isrc=")), "se consultó el ISRC");
  assert.ok(!urls().some((u) => u.includes("spotify.com/track")), "no hizo falta el id cross");
});

// ── Spotify ──────────────────────────────────────────────────

test("Spotify: no responde búsquedas por ISRC con resultados de texto", () => {
  const { api, peticiones } = cargarExtension("spotify-web-extracted", () => ({ statusCode: 200, body: {} }));
  const resultados = api.searchTracks('isrc:"USUM71703861"');
  assert.deepEqual(resultados, []);
  assert.equal(peticiones.length, 0, "no hay que salir a la red para una consulta que no se puede resolver");
});
