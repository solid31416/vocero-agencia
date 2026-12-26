/**
 * Prueba en pantalla de los íconos vivos (módulo de la agencia): la llama, el
 * sol y el copo de la temperatura, y el reloj de arena de quien espera.
 *
 * La temperatura y la espera se ponen al vuelo en lo que contesta el servidor:
 * no hace falta IA ni esperar minutos. Crea una cuenta y carga la demo: úsala
 * SOLO contra una base de ensayo.
 *   APP_BASE_URL=http://localhost:3400 CAPTURAS=carpeta node scripts/e2e-iconos-vivos.mjs
 */
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3400";
const OUT = process.env.CAPTURAS;
if (OUT) mkdirSync(OUT, { recursive: true });
let mal = 0;
let n = 0;
const ok = (nombre, v, extra = "") => {
  n++;
  if (!v) mal++;
  console.log(v ? `  OK   ${nombre}` : `  FAIL ${nombre}${extra ? ` — ${extra}` : ""}`);
};

const nav = await chromium.launch({ channel: "chrome" });
const errores = [];
const cuenta = { email: "ensayo@example.com", password: "ensayo-local-1234" };
const c0 = await nav.newContext();
const pide = (ruta, data) => c0.request.post(BASE + ruta, { headers: { origin: BASE }, ...(data ? { data } : {}) });
let r = await pide("/api/auth/sign-in/email", cuenta);
if (!r.ok()) r = await pide("/api/auth/sign-up/email", { ...cuenta, name: "Ensayo" });
if (!r.ok()) throw new Error(`no pude entrar: ${r.status()}`);
await pide("/api/seed/demo");
const guardada = await c0.storageState();

// No todos los CRM tienen termómetro: sin él, solo se prueba el reloj.
const conTermometro = (await c0.request.get(`${BASE}/api/termometro`)).status() !== 404;
console.log(`       termómetro: ${conTermometro ? "sí" : "no tiene"}`);
const TEMPS = conTermometro ? ["caliente", "tibia", "fria"] : [];
const ESPERAS = [2, 8, 40]; // quieto, ámbar y rojo
/** Copias de la bandeja para ver muchas filas a la vez. */
async function abrir({ copias = 1, ...opciones } = {}) {
  const c = await nav.newContext({ viewport: { width: 1360, height: 820 }, locale: "es-MX", storageState: guardada, ...opciones });
  const p = await c.newPage();
  p.setDefaultTimeout(9000);
  p.on("pageerror", (e) => errores.push(e.message.slice(0, 200)));
  let ids = [];
  await p.route(/\/api\/conversations(\?.*)?$/, async (ruta) => {
    const res = await ruta.fetch().catch(() => null);
    if (!res) return; // la página se cerró a media respuesta
    const cuerpo = await res.json();
    const lista = cuerpo.conversations ?? cuerpo;
    const base = Date.now();
    const nuevas = Array.from({ length: copias }, (_, k) => lista.map((x) => (k ? { ...x, id: `${x.id}-${k}` } : x)))
      .flat()
      .map((x, i) => ({
        ...x,
        espera:
          i < 3 || copias > 1
            ? { desde: new Date(base - ESPERAS[i % 3] * 60_000).toISOString(), hasta: new Date(base + 8 * 3_600_000).toISOString() }
            : null,
      }));
    ids = nuevas.map((x) => x.id);
    await ruta.fulfill({ response: res, json: Array.isArray(cuerpo) ? nuevas : { ...cuerpo, conversations: nuevas } });
  });
  await p.route("**/api/termometro", (ruta) =>
    ruta.fulfill({
      json: {
        activo: true,
        etiquetas: [],
        conversaciones: Object.fromEntries(
          ids.map((id, i) => [id, { temperatura: TEMPS[i % 3], etiquetas: [], razon: "Pidió precio", manual: false, actualizadoEn: new Date().toISOString() }])
        ),
      },
    })
  );
  await p.goto(`${BASE}/inbox`);
  await p.locator('[data-icono-vivo="reloj-rojo"]').first().waitFor();
  // La lista llega primero y la temperatura después, al avisarle que cambió.
  await p.evaluate(() => window.dispatchEvent(new Event("termometro:cambio")));
  if (conTermometro) await p.locator('[data-icono-vivo="caliente"]').first().waitFor();
  return p;
}
/** Cuántas partes se están moviendo y cada cuánto se repiten. */
const vida = (p, cual) =>
  p.locator(`[data-icono-vivo="${cual}"]`).first().evaluate((svg) => {
    const a = svg.getAnimations({ subtree: true }).filter((x) => x.playState === "running");
    const caja = svg.getBoundingClientRect();
    return { partes: a.length, ms: Math.max(0, ...a.map((x) => x.effect.getTiming().duration)), ancho: Math.round(caja.width) };
  });
const foto = (p, nombre) => (OUT ? p.screenshot({ path: `${OUT}/${nombre}.png` }) : null);

try {
  const p = await abrir();
  for (const t of TEMPS) {
    const v = await vida(p, t);
    const chip = await p.locator(`[data-temperatura="${t}"]`).first().innerText();
    ok(`${t}: se mueve y conserva su texto, sin emoji`, v.partes > 0 && v.ancho >= 12 && /^(Caliente|Tibio|Frío)$/.test(chip.trim()), JSON.stringify({ ...v, chip }));
  }
  const quieto = await vida(p, "reloj-neutro");
  const ambar = await vida(p, "reloj-ambar");
  const rojo = await vida(p, "reloj-rojo");
  ok("reloj: recién llegado, quieto", quieto.partes === 0, JSON.stringify(quieto));
  ok("reloj: ya lleva rato, cae la arena", ambar.partes === 4, JSON.stringify(ambar));
  ok("reloj: se pasó, va más rápido", rojo.partes === 4 && rojo.ms < ambar.ms, JSON.stringify({ rojo, ambar }));
  ok("cintillo de arriba: con el reloj del que más lleva", (await p.locator('[data-esperando-cintillo] [data-icono-vivo="reloj-rojo"]').count()) === 1);
  const aviso = p.locator('[data-esperando-aviso] [data-icono-vivo="reloj-rojo"]');
  ok("aviso de los 15 minutos: con su reloj", await aviso.waitFor({ timeout: 6000 }).then(() => true, () => false));
  await foto(p, "iconos-claro");
  if (conTermometro) {
    await p.locator("[data-temperatura]").first().click();
    const barra = p.locator("[data-termometro-barra]");
    await barra.getByRole("button", { name: "Cambiar" }).click();
    ok("al corregir a mano salen los tres", (await barra.locator("[data-icono-vivo]").count()) === 3);
    await foto(p, "iconos-chat");
  }
  await p.unrouteAll({ behavior: "ignoreErrors" });
  await p.context().close();

  const q = await abrir({ reducedMotion: "reduce" });
  const movidas = await q.evaluate(() => [...document.querySelectorAll("[data-icono-vivo]")].flatMap((s) => s.getAnimations({ subtree: true })).length);
  const hilo = await q.locator('[data-icono-vivo="reloj-rojo"] .mov-arena-hilo').first().evaluate((e) => getComputedStyle(e).opacity);
  ok("«menos movimiento»: todo quieto y a la vista", movidas === 0 && hilo === "0", JSON.stringify({ movidas, hilo }));

  const t = await abrir({ viewport: { width: 375, height: 812 } });
  ok("teléfono: no se desborda", await t.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await foto(t, "iconos-telefono");

  // Con muchas filas: cuánto trabaja el navegador con movimiento y sin él.
  const uso = async (pg) => {
    const cdp = await pg.context().newCDPSession(pg);
    await cdp.send("Performance.enable");
    const lee = async () => (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "TaskDuration").value;
    await pg.waitForTimeout(1500);
    const a = await lee();
    await pg.waitForTimeout(3000);
    return Math.round((((await lee()) - a) / 3) * 100);
  };
  const muchas = await abrir({ copias: 12 });
  const filas = await muchas.locator('[data-icono-vivo^="reloj"]').count();
  const con = await uso(muchas);
  await muchas.emulateMedia({ reducedMotion: "reduce" });
  const sin = await uso(muchas);
  ok(`${filas} chats a la vez: el navegador va desahogado`, con < 35, `${con} %`);
  console.log(`       trabajo del navegador: ${con} % con movimiento, ${sin} % quieto`);
} catch (e) {
  ok("la prueba terminó", false, e.message.split("\n")[0]);
}
ok("sin errores en la consola", errores.length === 0, errores.join(" | "));
await nav.close();
console.log(`${n - mal} de ${n} bien`);
process.exit(mal ? 1 : 0);
