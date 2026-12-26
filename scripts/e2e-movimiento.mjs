/**
 * Prueba en pantalla del movimiento del CRM (módulo de la agencia): la silueta
 * al cargar, el aviso al guardar y el festejo de una venta ganada.
 *
 * Es la misma en todos los CRM. Crea una cuenta y carga la demo: úsala SOLO
 * contra una base de ensayo, con ESPERA_HUMANO y los módulos del CRM encendidos.
 *   APP_BASE_URL=http://localhost:3400 CAPTURAS=carpeta node scripts/e2e-movimiento.mjs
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
const cuenta = { email: "ensayo@example.com", password: "ensayo-local-1234" };
const errores = [];
let guardada; // se entra una vez: el servidor limita los intentos de entrada
async function sesion(opciones = {}) {
  const c = await nav.newContext({ viewport: { width: 1360, height: 820 }, locale: "es-MX", ...(guardada ? { storageState: guardada } : {}), ...opciones });
  const pide = (ruta, data, method = "POST") => c.request.fetch(BASE + ruta, { method, headers: { origin: BASE }, ...(data ? { data } : {}) });
  if (!guardada) {
    let r = await pide("/api/auth/sign-in/email", cuenta);
    if (!r.ok()) r = await pide("/api/auth/sign-up/email", { ...cuenta, name: "Ensayo" });
    if (!r.ok()) throw new Error(`no pude entrar: ${r.status()} ${await r.text()}`);
    guardada = await c.storageState();
  }
  const p = await c.newPage();
  p.setDefaultTimeout(9000);
  p.on("pageerror", (e) => errores.push(e.message.slice(0, 200)));
  return { p, pide };
}
const foto = (p, nombre) => (OUT ? p.screenshot({ path: `${OUT}/${nombre}.png` }) : null);
/** Alenta una respuesta para poder ver la silueta. */
const lento = (p, patron, ms = 900) =>
  p.route(patron, async (r) => {
    await new Promise((x) => setTimeout(x, ms));
    await r.continue().catch(() => {});
  });

const { p, pide } = await sesion();
await pide("/api/seed/demo");

async function carga(ruta, patron, tipo, nombre, nunca) {
  const { p: q } = await sesion();
  await lento(q, patron);
  // Vigila cada cambio de la pantalla: un parpadeo dura menos que una captura.
  if (nunca)
    await q.addInitScript((texto) => {
      new MutationObserver(() => {
        if (document.body?.innerText.includes(texto)) window.seAsomo = true;
      }).observe(document, { childList: true, subtree: true });
    }, nunca);
  await q.goto(BASE + ruta, { waitUntil: "domcontentloaded" });
  const s = q.locator(`[data-esqueleto="${tipo}"]`).first();
  const salio = await s.waitFor({ timeout: 8000 }).then(() => true, () => false);
  await q.waitForTimeout(500);
  await foto(q, `carga-${nombre}`);
  const seFue = await s.waitFor({ state: "detached", timeout: 10_000 }).then(() => true, () => false);
  await q.waitForTimeout(300);
  const vacio = await q.evaluate(() => window.seAsomo === true);
  ok(`${nombre}: silueta mientras carga y luego se quita`, salio && seFue && !vacio, JSON.stringify({ salio, seFue, vacio }));
  await q.context().close();
}

try {
  // Cada CRM tiene sus módulos: solo se prueban las pantallas que existen.
  const PANTALLAS = [
    ["/pipeline", "**/api/pipeline/board", "tablero", "pipeline"],
    ["/contacts", "**/api/contacts?**", "tarjetas", "contactos", "Sin contactos"],
    ["/inbox", "**/api/conversations**", "chats", "bandeja"],
    ["/agent", "**/api/agent/profile", "tarjetas", "agente"],
    ["/cotizaciones", "**/api/cotizaciones**", "tarjetas", "cotizaciones"],
    ["/pedidos", /\/api\/(pedidos|orders)/, "tarjetas", "pedidos"],
    ["/paquetes", "**/api/paquetes**", "tarjetas", "paquetes"],
    ["/bookings/por-marcar", "**/api/bookings/sin-cerrar", "tarjetas", "por marcar"],
    ["/contacts/frecuentes", "**/api/frecuentes**", "tarjetas", "frecuentes"],
    ["/pedidos/frecuentes", "**/api/frecuentes**", "tarjetas", "clientes frecuentes"],
  ];
  const hay = [];
  for (const x of PANTALLAS) if ((await p.request.get(BASE + x[0], { maxRedirects: 0 })).status() === 200) hay.push(x);
  console.log(`       pantallas: ${hay.map((x) => x[3]).join(", ")}`);
  for (let i = 0; i < hay.length; i += 3) await Promise.all(hay.slice(i, i + 3).map((x) => carga(...x)));

  // ── Guardar: la tarjeta «Nadie ha contestado» está en todos los CRM (ESPERA_HUMANO=on)
  const espera = p.locator("[data-espera-card]");
  for (const ruta of ["/settings/ai", "/settings/templates?pestana=avisos"]) {
    await p.goto(BASE + ruta);
    if (await espera.waitFor({ timeout: 5000 }).then(() => true, () => false)) break;
  }
  const interruptor = espera.getByRole("switch").first();
  if ((await interruptor.getAttribute("aria-checked")) === "false") await interruptor.click();
  const guardar = espera.getByRole("button", { name: /^Guardar/ }).first();
  await guardar.click();
  const bien = espera.locator('[data-aviso-guardar="ok"]').first();
  await bien.waitFor({ timeout: 8000 });
  await p.waitForTimeout(400);
  await foto(p, "guardado");
  ok("al guardar sale la palomita con su texto", /Guardado/.test(await bien.innerText()));
  await p.route("**/api/**", (r) => (r.request().method() === "GET" ? r.continue() : r.fulfill({ status: 500, contentType: "application/json", body: '{"error":{"message":"Falla de ensayo"}}' })));
  await guardar.click();
  const error = p.locator('[data-aviso-guardar="error"]').first();
  ok("si no se guarda, lo dice en rojo", await error.waitFor({ timeout: 8000 }).then(() => true, () => false));
  await foto(p, "guardado-error");
  await p.unroute("**/api/**");

  // ── Venta ganada
  const tablero = async () => (await (await pide("/api/pipeline/board", null, "GET")).json());
  let d = await tablero();
  const ganada = d.stages.find((s) => s.kind === "won");
  const abiertas = () => d.leads.filter((l) => d.stages.find((s) => s.id === l.stageId)?.kind === "open");
  ok("la demo trae tratos abiertos y una etapa ganada", !!ganada && abiertas().length >= 4, String(abiertas().length));
  const fiesta = p.locator("[data-venta-ganada]");
  const tarjeta = (l) => p.getByRole("button", { name: `Abrir el trato de ${l.contact.name}`, exact: true }).first();
  async function arrastra(l, etapa) {
    const a = await tarjeta(l).boundingBox();
    const b = await p.getByText(etapa.name, { exact: true }).first().boundingBox();
    await p.mouse.move(a.x + 40, a.y + 12);
    await p.mouse.down();
    await p.mouse.move(a.x + 60, a.y + 30, { steps: 4 });
    await p.mouse.move(b.x + 40, b.y + 120, { steps: 12 });
    await p.mouse.up();
  }
  await p.goto(`${BASE}/pipeline`);
  const [uno, dos, tres] = abiertas();
  await tarjeta(uno).waitFor();

  // Si el servidor no lo acepta, no se festeja.
  await p.route("**/api/pipeline/leads/**", (r) => r.fulfill({ status: 500, body: "{}" }));
  await arrastra(uno, ganada);
  await p.waitForTimeout(700);
  ok("si el cambio no se guarda, no festeja", (await fiesta.count()) === 0);
  await p.unroute("**/api/pipeline/leads/**");
  await p.waitForTimeout(300);

  await arrastra(uno, ganada);
  await fiesta.waitFor({ timeout: 5000 });
  const t0 = Date.now();
  await p.waitForTimeout(330);
  await foto(p, "venta-1");
  const texto = await fiesta.innerText();
  ok("arrastrar a ganada festeja con el nombre", texto.includes("¡Venta ganada!") && texto.includes(uno.contact.name), texto);
  ok("no estorba: los clics pasan", await p.evaluate(() => {
    const c = document.querySelector('[data-venta-ganada] [role="status"]').getBoundingClientRect();
    return !document.elementFromPoint(c.x + c.width / 2, c.y + c.height / 2)?.closest("[data-venta-ganada]");
  }));
  await p.waitForTimeout(400);
  await foto(p, "venta-2");
  await fiesta.waitFor({ state: "detached", timeout: 4000 });
  ok("se va sola en unos 2 segundos", Date.now() - t0 < 2600, `${Date.now() - t0} ms`);

  const abierta = d.stages.find((s) => s.kind === "open" && s.id !== dos.stageId);
  await tarjeta(dos).click();
  await p.getByRole("button", { name: `Mover a ${abierta.name}`, exact: true }).click();
  await p.waitForTimeout(700);
  ok("pasar a otra etapa abierta no festeja", (await fiesta.count()) === 0);
  await p.getByRole("button", { name: `Mover a ${ganada.name}`, exact: true }).click();
  ok("ganar desde el cajón también festeja", await fiesta.waitFor({ timeout: 5000 }).then(() => true, () => false));

  await p.goto(`${BASE}/inbox?contact=${tres.contact.id}`);
  const boton = p.getByRole("button", { name: ganada.name, exact: true }).first();
  if (await boton.waitFor({ timeout: 8000 }).then(() => true, () => false)) {
    await boton.click();
    ok("ganar desde el chat también festeja", await fiesta.waitFor({ timeout: 5000 }).then(() => true, () => false));
    await p.waitForTimeout(450);
    await foto(p, "venta-chat");
  } else {
    ok("ganar desde el chat también festeja", false, "no encontré la etapa en el panel");
    await foto(p, "falla-chat");
  }
  d = await tablero();
  ok("las tres ventas quedaron guardadas", [uno, dos, tres].every((l) => d.leads.find((x) => x.id === l.id)?.stageId === ganada.id));

  // ── Menos movimiento y teléfono
  const { p: q } = await sesion({ reducedMotion: "reduce", viewport: { width: 390, height: 844 } });
  const cuatro = abiertas()[0];
  await q.goto(`${BASE}/pipeline`);
  await q.getByRole("button", { name: `Abrir el trato de ${cuatro.contact.name}`, exact: true }).first().click();
  await q.getByRole("button", { name: `Mover a ${ganada.name}`, exact: true }).click();
  await q.locator("[data-venta-ganada]").waitFor({ timeout: 5000 });
  await foto(q, "venta-telefono");
  ok("con «menos movimiento» no hay papelitos y sí el aviso", await q.evaluate(() => getComputedStyle(document.querySelector(".mov-papelito")).display === "none" && document.querySelector('[data-venta-ganada] [role="status"]').getBoundingClientRect().right <= innerWidth));
} catch (e) {
  ok("la prueba terminó", false, e.message.split("\n").slice(0, 3).join(" | "));
  await foto(p, "falla");
}
ok("sin errores en pantalla", errores.length === 0, [...new Set(errores)].slice(0, 4).join(" · "));
console.log(`\n${n - mal} de ${n} bien`);
await nav.close();
process.exit(mal ? 1 : 0);
