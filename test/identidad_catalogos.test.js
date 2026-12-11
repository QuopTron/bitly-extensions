// ─────────────────────────────────────────────────────────────
// identidad_catalogos.test.js — Tidal, Qobuz, SoundCloud y Pandora.
//
// Estas cuatro no tuvieron el bug del «primer resultado», pero tampoco tenían
// nada que lo impidiera: acá queda fijado cómo deciden, para que un cambio en
// sus matchers no devuelva otra grabación sin que nadie lo note.
//
// Se ejecuta con `npm test`.
// ─────────────────────────────────────────────────────────────

const test = require("node:test");
const assert = require("node:assert");
const { cargarExtension } = require("./ayudas");

const ISRC = "USUM71703861";
const LARGO = 217000; // 3:37

// ── Tidal ───────────────────────────────────────────────────

test("Tidal: el ISRC exacto gana y sigue exigiendo la duración", () => {
  const { interno } = cargarExtension("tidal-web-extracted");
  const casa = (track, isrc = ISRC, duracion = LARGO) =>
    interno.tidalTrackMatchesRequest(track, isrc, "Havana", "Camila Cabello", duracion);

  const buena = { name: "Havana", isrc: ISRC, artists: "Camila Cabello", duration: 217 };
  assert.equal(casa(buena), true);

  // Mismo ISRC pero la versión que llega dura 9 minutos: no es la de estudio.
  assert.equal(casa({ ...buena, duration: 540 }), false);

  // Sin ISRC coincidente, decide título + artista + duración.
  const sinIsrc = { name: "Havana", artists: "Camila Cabello", duration: 217 };
  assert.equal(casa(sinIsrc, ISRC), true);

  // Otro artista con el mismo título no pasa.
  assert.equal(casa({ name: "Havana", artists: "Otro Artista Cualquiera", duration: 217 }, ISRC), false);
});

// ── Qobuz ───────────────────────────────────────────────────

test("Qobuz: misma regla, con el artista en el formato de Qobuz", () => {
  const { interno } = cargarExtension("qobuz-web-extracted");
  const casa = (track) =>
    interno.qobuzTrackMatchesRequest(track, ISRC, "Havana", "Camila Cabello", LARGO);

  const buena = { title: "Havana", isrc: ISRC, performer: { name: "Camila Cabello" }, duration: 217 };
  assert.equal(casa(buena), true);

  assert.equal(casa({ ...buena, duration: 540 }), false);
  assert.equal(
    casa({ title: "Havana", performer: { name: "Otro Artista Cualquiera" }, duration: 217 }),
    false
  );
});

// ── SoundCloud ──────────────────────────────────────────────

test("SoundCloud: elige por artista y no por el orden de la búsqueda", () => {
  const { interno } = cargarExtension("soundcloud-extracted");
  const elegido = interno.findBestMatch(
    [
      { id: 1, title: "Havana", duration: 217, user: { username: "Cover Covers" } },
      { id: 2, title: "Havana", duration: 217, user: { username: "Camila Cabello" } },
    ],
    "Havana",
    "Camila Cabello",
    LARGO,
    65
  );
  assert.equal(elegido && elegido.id, 2);
});

test("SoundCloud: sin nada parecido, no elige", () => {
  const { interno } = cargarExtension("soundcloud-extracted");
  const elegido = interno.findBestMatch(
    [{ id: 3, title: "Otra Canción Totalmente Distinta", duration: 200, user: { username: "Alguien" } }],
    "Havana",
    "Camila Cabello",
    LARGO,
    65
  );
  assert.equal(elegido, null);
});

// ── Pandora ─────────────────────────────────────────────────

test("Pandora: acepta el id directo y no inventa cuando no hay ninguno", () => {
  const { api } = cargarExtension("pandora-extracted", () => ({ statusCode: 404, body: {} }));

  const conId = api.checkAvailability(ISRC, "Havana", "Camila Cabello", { spotify_id: "TR:123456789" });
  assert.equal(conId.available, true);
  assert.equal(conId.track_id, "TR:123456789");

  const sinNada = api.checkAvailability(ISRC, "Havana", "Camila Cabello", {});
  assert.equal(sinNada.available, false);
});
