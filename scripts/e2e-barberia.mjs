/**
 * Self-test E2E de comportamiento — Barbería: una agenda por barbero con un
 * solo WhatsApp, servicios con precio y la cita manual.
 *
 * Conduce la app real (mocks de WhatsApp) como lo harían el operador y el
 * cerebro (Nea) por `/api/bot/*`:
 *  - Ajustes: alta de barberos (uno con horario propio) y de servicios;
 *  - el perfil del agente lleva la lista de precios; el contexto, las agendas;
 *  - disponibilidad sin barbero (cada hora una vez, cada una dice con quién)
 *    y con `agendaId` (solo los de ese barbero);
 *  - el agente reserva con un barbero y otro barbero toma la MISMA hora;
 *  - la cita manual con barbero y servicio, y el choque con el mismo barbero;
 *  - un bloqueo de toda la barbería quita la hora a todos;
 *  - la UI: menú de barbería, Ajustes → Barberos/Servicios, «Nueva cita».
 * Con la agenda apagada, Barberos y Servicios son 404.
 *
 * Uso: node --env-file=.env scripts/e2e-barberia.mjs
 * Requiere: app viva con WA_MOCK_ENABLED=true, BOT_API_KEY, BD migrada y Playwright.
 */
import { chromium } from "playwright";
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const AGENDA = /^(on|1|true|si|sí|yes)$/i.test((process.env.AGENDA ?? "").trim());
const BOT_KEY = process.env.BOT_API_KEY ?? "";
const TZ = "America/Mexico_City";
const PN = "PN-E2E-BARB";
const CORRIDA = Date.now();
const SHOTS = process.env.E2E_SHOTS_DIR ?? null;

let failures = 0;
let checks = 0;
function ok(name, cond, extra = "") {
  checks++;
  if (cond) console.log(`  OK  ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ""}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 20000) {
  const t0 = Date.now();
  for (;;) {
    try {
      if (await fn()) return true;
    } catch {
      /* reintenta */
    }
    if (Date.now() - t0 > ms) return false;
    await sleep(400);
  }
}

function offsetMin(date, tz) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(date)
      .map((x) => [x.type, x.value])
  );
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return (asUtc - date.getTime()) / 60000;
}
function wallToUtc(day, hhmm, tz = TZ) {
  const [y, m, d] = day.split("-").map(Number);
  const [h, mi] = hhmm.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  let ts = guess - offsetMin(new Date(guess), tz) * 60000;
  const second = offsetMin(new Date(ts), tz);
  if (second !== offsetMin(new Date(guess), tz)) ts = guess - second * 60000;
  return new Date(ts).toISOString();
}
const dayIn = (instant, tz = TZ) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(instant)
  );
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

// E2E_BROWSER_CHANNEL=chrome usa el Chrome instalado si Playwright no bajó el suyo.
const browser = await chromium.launch(
  process.env.E2E_BROWSER_CHANNEL ? { channel: process.env.E2E_BROWSER_CHANNEL } : {}
);
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "es-MX" });
const req = ctx.request;

async function call(path, opts = {}, headers = {}) {
  const res = await req.fetch(`${BASE}${path}`, {
    method: opts.method ?? "GET",
    headers: { origin: BASE, "content-type": "application/json", ...headers },
    data: opts.body,
    failOnStatusCode: false,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    /* sin cuerpo */
  }
  return { status: res.status(), json };
}
const api = (path, opts) => call(path, opts);
const bot = (path, opts) => call(path, opts, { "x-api-key": BOT_KEY });

const created = [];
let sql = null;

async function upsertPorNombre(lista, ruta, clave, body) {
  const existente = (await api(ruta)).json?.[lista]?.find((x) => x.name === body.name);
  if (existente) {
    const r = await api(`${ruta}/${existente.id}`, { method: "PATCH", body: { ...body, active: true } });
    return r.json?.[clave] ?? existente;
  }
  const r = await api(ruta, { method: "POST", body });
  ok(`alta de «${body.name}»`, r.status === 201, `status=${r.status} ${JSON.stringify(r.json)}`);
  return r.json?.[clave] ?? null;
}

async function main() {
  console.log("== Setup: login ==");
  let su = await api("/api/auth/sign-up/email", {
    method: "POST",
    body: { email: "e2e@vocero.test", password: "password-e2e-123", name: "Operador E2E" },
  });
  if (su.status >= 400) {
    su = await api("/api/auth/sign-in/email", {
      method: "POST",
      body: { email: "e2e@vocero.test", password: "password-e2e-123" },
    });
  }
  ok("registro o login del operador", su.status < 400, `status=${su.status}`);

  if (!AGENDA) {
    console.log("\n== Agenda apagada: Barberos y Servicios no existen ==");
    for (const p of ["/api/barberos", "/api/servicios"]) {
      const r = await api(p);
      ok(`GET ${p} → 404`, r.status === 404, `status=${r.status}`);
    }
    return;
  }

  await api("/api/settings/whatsapp", {
    method: "PUT",
    body: { wabaId: "WABA-E2E-BARB", phoneNumberId: PN, token: "tok-e2e" },
  });
  const todos = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  const horario = await api("/api/calendar/settings", {
    method: "PUT",
    body: {
      timezone: TZ,
      weeklyHours: Object.fromEntries(todos.map((d) => [d, [{ start: "10:00", end: "14:00" }]])),
      slotMinutes: 60,
      bufferMinutes: 0,
      minNoticeHours: 0,
      maxDaysAhead: 7,
    },
  });
  ok("horario de la barbería 10:00–14:00, turnos de 1 h", horario.status < 400, `status=${horario.status} ${JSON.stringify(horario.json)}`);

  console.log("\n== Ajustes → Barberos y Servicios ==");
  const tono = await upsertPorNombre("barberos", "/api/barberos", "barbero", {
    name: "Toño",
    description: "Cortes clásicos",
    weeklyHours: null,
  });
  const memo = await upsertPorNombre("barberos", "/api/barberos", "barbero", {
    name: "Memo",
    description: "Fades y barba",
    weeklyHours: Object.fromEntries(todos.map((d) => [d, [{ start: "12:00", end: "14:00" }]])),
  });
  const corte = await upsertPorNombre("servicios", "/api/servicios", "servicio", {
    name: "Corte",
    priceCents: 25000,
    durationMinutes: 30,
  });
  await upsertPorNombre("servicios", "/api/servicios", "servicio", {
    name: "Barba",
    priceCents: 15050,
    durationMinutes: 20,
  });
  ok("hay dos barberos y un servicio con id", Boolean(tono?.id && memo?.id && corte?.id));
  if (!tono?.id || !memo?.id || !corte?.id) return;
  // Otros barberos de corridas viejas apagados: el reparto es entre estos dos.
  for (const b of (await api("/api/barberos")).json?.barberos ?? []) {
    if (b.id !== tono.id && b.id !== memo.id && b.active) {
      await api(`/api/barberos/${b.id}`, { method: "PATCH", body: { active: false } });
    }
  }
  const malo = await api("/api/servicios", { method: "POST", body: { name: "X", priceCents: 100, durationMinutes: 1 } });
  ok("un servicio de 1 minuto se rechaza (422)", malo.status === 422, `status=${malo.status}`);
  const sinNombre = await api("/api/barberos", { method: "POST", body: { name: "  " } });
  ok("un barbero sin nombre se rechaza (422)", sinNombre.status === 422, `status=${sinNombre.status}`);

  console.log("\n== El cerebro: perfil y contexto ==");
  const LEAD = "5214627300001";
  await api("/api/dev/wa-mock/inbound", {
    method: "POST",
    body: { phoneNumberId: PN, from: LEAD, name: "Cliente barbería", text: "¿tienen lugar mañana?", waMessageId: `wamid.e2e.barb.${CORRIDA}` },
  });
  let conv = null;
  await until(async () => {
    const convs = (await api("/api/conversations")).json?.conversations ?? [];
    conv = convs.find((c) => c.contact?.phone === "524627300001") ?? null;
    return conv;
  });
  ok("hay una conversación del cliente", Boolean(conv));
  if (!conv) return;

  const perfil = await bot("/api/bot/profile");
  const kb = JSON.stringify(perfil.json ?? {});
  ok("el perfil del agente trae la lista de precios", perfil.status === 200 && kb.includes("Corte: $250.00, 30 min") && kb.includes("Barba: $150.50, 20 min"), `status=${perfil.status}`);

  const contexto = await bot(`/api/bot/context?conversationId=${conv.id}`);
  const agendas = contexto.json?.booking?.agendas ?? [];
  ok(
    "el contexto trae booking.agendas con los dos barberos",
    agendas.length === 2 && agendas.some((a) => a.id === tono.id && a.name === "Toño") && agendas.some((a) => a.id === memo.id),
    JSON.stringify(agendas)
  );

  console.log("\n== Disponibilidad por barbero ==");
  const D = addDays(dayIn(Date.now()), 1);
  const disp = (q) => bot(`/api/bot/availability?conversationId=${conv.id}&date=${D}${q}`);
  const libres = await disp("");
  const slots = libres.json?.slots ?? [];
  ok("sin barbero: las 4 horas del día", slots.map((s) => s.time).join(",") === "10:00,11:00,12:00,13:00", slots.map((s) => s.time).join(","));
  ok("cada hora sale una vez", new Set(slots.map((s) => s.startUtc)).size === slots.length);
  ok("cada hora dice con quién (agenda + etiqueta)", slots.length > 0 && slots.every((s) => s.agenda?.id && s.label.endsWith(`con ${s.agenda.name}`)), JSON.stringify(slots.map((s) => s.label)));
  ok("10:00 y 11:00 solo puede Toño (Memo entra a las 12)", slots.filter((s) => s.time < "12:00").every((s) => s.agenda?.id === tono.id));

  const deMemo = (await disp(`&agendaId=${memo.id}`)).json?.slots ?? [];
  ok("con agendaId de Memo: solo su horario (12 y 13)", deMemo.map((s) => s.time).join(",") === "12:00,13:00" && deMemo.every((s) => s.agenda?.id === memo.id), deMemo.map((s) => s.label).join(" | "));

  console.log("\n== El agente reserva ==");
  const s12memo = deMemo.find((s) => s.time === "12:00");
  const r1 = await bot("/api/bot/bookings", { method: "POST", body: { conversationId: conv.id, startUtc: s12memo.startUtc } });
  if (r1.status === 201) created.push(r1.json.bookingId);
  ok("reserva con Memo a las 12:00 (oferta de Memo)", r1.status === 201 && /con Memo/.test(r1.json?.label ?? ""), `status=${r1.status} ${JSON.stringify(r1.json)}`);

  const deTono = (await disp(`&agendaId=${tono.id}`)).json?.slots ?? [];
  ok("la cita de Memo no ocupa a Toño: Toño sigue libre a las 12", deTono.some((s) => s.time === "12:00"), deTono.map((s) => s.time).join(","));
  const s12tono = deTono.find((s) => s.time === "12:00");
  const r2 = s12tono
    ? await bot("/api/bot/bookings", { method: "POST", body: { conversationId: conv.id, startUtc: s12tono.startUtc } })
    : { status: 0 };
  if (r2.status === 201) created.push(r2.json.bookingId);
  ok("Toño toma la MISMA hora (12:00) sin chocar", r2.status === 201 && /con Toño/.test(r2.json?.label ?? ""), `status=${r2.status} ${JSON.stringify(r2.json)}`);

  const despues = (await disp("")).json?.slots ?? [];
  ok("sin barbero, las 12:00 ya no se ofrecen (los dos ocupados)", !despues.some((s) => s.time === "12:00"), despues.map((s) => s.time).join(","));

  console.log("\n== Cita manual (operador) ==");
  const m1 = await api("/api/bookings", {
    method: "POST",
    body: {
      kind: "session",
      contactId: conv.contact.id,
      conversationId: conv.id,
      startUtc: wallToUtc(D, "13:00"),
      barberoId: memo.id,
      servicioId: corte.id,
      notes: "Corte con Memo",
    },
  });
  if (m1.status === 201) created.push(m1.json.booking.id);
  ok("cita manual con Memo + Corte a las 13:00", m1.status === 201, `status=${m1.status} ${JSON.stringify(m1.json)}`);
  const m2 = await api("/api/bookings", {
    method: "POST",
    body: { kind: "session", contactId: conv.contact.id, startUtc: wallToUtc(D, "13:00"), barberoId: memo.id },
  });
  if (m2.status === 201) created.push(m2.json.booking.id);
  ok("otra cita con Memo a la misma hora se rechaza", m2.status === 409, `status=${m2.status} ${JSON.stringify(m2.json)}`);

  const lista = (await api(`/api/bookings?from=${D}&to=${D}`)).json?.bookings ?? [];
  const manual = lista.find((b) => b.id === m1.json?.booking?.id);
  ok("la lista trae barbero y servicio de la cita manual", manual?.barbero?.name === "Memo" && manual?.servicio?.name === "Corte", JSON.stringify(manual ?? null));
  const delAgente = lista.find((b) => b.id === r2.json?.bookingId);
  ok("la cita del agente quedó con Toño", delAgente?.barbero?.id === tono.id, JSON.stringify(delAgente?.barbero ?? null));

  if (process.env.DATABASE_URL) {
    sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
    const filas = await sql`select id, barbero_id, servicio_id from booking where id in ${sql(created)}`;
    const porId = Object.fromEntries(filas.map((f) => [f.id, f]));
    ok("en la BD: barbero_id de cada cita", porId[r1.json?.bookingId]?.barbero_id === memo.id && porId[r2.json?.bookingId]?.barbero_id === tono.id);
    ok("en la BD: servicio_id de la cita manual", porId[m1.json?.booking?.id]?.servicio_id === corte.id);
  }

  console.log("\n== Bloqueo de toda la barbería ==");
  const blk = await api("/api/bookings", {
    method: "POST",
    body: { kind: "block", startUtc: wallToUtc(D, "10:00"), durationMinutes: 60, notes: "Junta" },
  });
  if (blk.status === 201) created.push(blk.json.booking.id);
  ok("bloqueo a las 10:00 sin barbero", blk.status === 201, `status=${blk.status}`);
  const trasBloqueo = (await disp(`&agendaId=${tono.id}`)).json?.slots ?? [];
  ok("Toño ya no ofrece las 10:00", !trasBloqueo.some((s) => s.time === "10:00"), trasBloqueo.map((s) => s.time).join(","));

  const blkMemo = await api("/api/bookings", {
    method: "POST",
    body: { kind: "block", startUtc: wallToUtc(D, "11:00"), durationMinutes: 60, notes: "Descanso Toño", barberoId: tono.id },
  });
  if (blkMemo.status === 201) created.push(blkMemo.json.booking.id);
  const tonoTras = (await disp(`&agendaId=${tono.id}`)).json?.slots ?? [];
  ok("un bloqueo solo de Toño le quita las 11:00", blkMemo.status === 201 && !tonoTras.some((s) => s.time === "11:00"), `status=${blkMemo.status} ${tonoTras.map((s) => s.time).join(",")}`);

  console.log("\n== UI ==");
  const page = await ctx.newPage();
  await page.goto(`${BASE}/inbox`, { waitUntil: "domcontentloaded" });
  await page.locator('a[href="/bookings"]').first().waitFor({ timeout: 30000 }).catch(() => {});
  ok("el menú tiene Citas y Clientes", (await page.locator('a[href="/bookings"]').count()) > 0 && (await page.getByRole("link", { name: "Clientes" }).count()) > 0);
  ok("el menú no tiene Pipeline ni Laboratorio", (await page.locator('a[href="/pipeline"]').count()) === 0 && (await page.locator('a[href="/lab"]').count()) === 0);

  await page.goto(`${BASE}/settings/barberos`, { waitUntil: "domcontentloaded" });
  ok("Ajustes → Barberos lista a Toño y Memo", await until(async () => (await page.getByText("Toño").count()) > 0 && (await page.getByText("Memo").count()) > 0));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/barberos.png`, fullPage: true });

  await page.goto(`${BASE}/settings/servicios`, { waitUntil: "domcontentloaded" });
  ok("Ajustes → Servicios muestra el Corte con su precio", await until(async () => (await page.getByText("Corte").count()) > 0 && (await page.getByText(/\$250/).count()) > 0));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/servicios.png`, fullPage: true });

  await page.goto(`${BASE}/bookings?vista=dia&fecha=${D}`, { waitUntil: "domcontentloaded" });
  const nueva = page.getByRole("button", { name: /Nueva cita/ });
  ok("Citas tiene el botón «Nueva cita»", await until(async () => (await nueva.count()) > 0));
  ok("Citas tiene el filtro de barbero", await until(async () => (await page.getByText("Todos los barberos").count()) > 0));
  ok("el calendario muestra con quién es la cita", await until(async () => (await page.getByText(/Memo/).count()) > 0));
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/citas-dia.png`, fullPage: true });

  if ((await nueva.count()) > 0) {
    await nueva.first().click();
    const dialogo = page.getByRole("dialog");
    ok("«Nueva cita» abre el diálogo con barbero y servicio", await until(async () => (await dialogo.count()) > 0 && (await dialogo.getByText(/El que esté libre/).count()) > 0));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/nueva-cita.png` });
  }
}

try {
  await main();
} catch (err) {
  failures++;
  console.log(`  FAIL excepción: ${err?.stack ?? err}`);
} finally {
  await Promise.all(created.map((id) => api(`/api/bookings/${id}`, { method: "PATCH", body: { action: "cancel" } })));
  await sql?.end().catch(() => {});
  await browser.close();
  console.log(`\n${checks - failures}/${checks} comprobaciones OK`);
  process.exit(failures ? 1 : 0);
}
