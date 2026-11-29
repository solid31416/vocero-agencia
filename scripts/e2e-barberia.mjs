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
const encendido = (k) => /^(on|1|true|si|sí|yes)$/i.test((process.env[k] ?? "").trim());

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
const cobros = [];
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

  // ───────────── Módulos de la barbería (cada uno solo si su bandera está encendida) ─────────────
  if (!sql && process.env.DATABASE_URL) sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
  const outbox = async () => (await api("/api/dev/wa-mock/outbox")).json?.outbox ?? [];

  if (encendido("RECORDATORIOS_CITAS") && r2.status === 201) {
    console.log("\n== Recordatorio de cita (con botones) ==");
    // Un aviso que vence justo ahora para la cita de Toño a las 12:00.
    const minutos = Math.ceil((Date.parse(s12tono.startUtc) - Date.now()) / 60000);
    const put = await api("/api/settings/recordatorios", {
      method: "PUT",
      body: {
        activo: true,
        avisos: [minutos],
        texto: "Hola {nombre} 💈 Te recordamos tu cita{servicio}{barbero} el {fecha} a las {hora}.",
        plantillaId: null,
        botones: true,
      },
    });
    ok("se encienden los recordatorios", put.status === 200, `status=${put.status} ${JSON.stringify(put.json)}`);
    const antes = (await outbox()).length;
    const t = await api("/api/dev/tanda?que=recordatorios", { method: "POST" });
    ok("la pasada manda el recordatorio", (t.json?.enviados ?? 0) >= 1, JSON.stringify(t.json));
    const nuevos = (await outbox()).slice(antes);
    const conBotones = nuevos.find((m) => m.type === "interactive" && JSON.stringify(m.body).includes("con Toño"));
    ok("salió con botones y dice con quién", Boolean(conBotones), JSON.stringify(nuevos.map((m) => m.type)));
    const idConfirmo = JSON.stringify(conBotones?.body ?? {}).match(/agcita:c:rec_[a-z0-9]+/)?.[0];
    ok("trae el botón Confirmo", Boolean(idConfirmo));
    if (idConfirmo) {
      await api("/api/dev/wa-mock/inbound", {
        method: "POST",
        body: {
          phoneNumberId: PN,
          from: LEAD,
          name: "Cliente barbería",
          waMessageId: `wamid.e2e.barb.confirmo.${CORRIDA}`,
          type: "interactive",
          interactive: { type: "button_reply", button_reply: { id: idConfirmo, title: "Confirmo" } },
        },
      });
      const confirmo = await until(async () => {
        const envios = (await api("/api/settings/recordatorios")).json?.envios ?? [];
        const envioId = idConfirmo.split(":")[2];
        return envios.some((e) => e.id === envioId && e.respuesta === "confirmo");
      });
      ok("al tocar «Confirmo» queda anotado", Boolean(confirmo));
    }
    await api("/api/settings/recordatorios", { method: "PUT", body: { ...put.json?.config, activo: false } });
  }

  if (encendido("CAJA") && m1.status === 201) {
    console.log("\n== Caja y comisiones ==");
    const hoy = dayIn(Date.now());
    const q = `/api/caja?from=${hoy}&to=${D}`;
    // Cobros de corridas viejas en el rango, fuera: los totales son de esta corrida.
    for (const c of (await api(q)).json?.cobros ?? []) await api(`/api/caja/cobros/${c.id}`, { method: "DELETE" });
    let caja = await api(q);
    ok("GET /api/caja responde", caja.status === 200, `status=${caja.status} ${JSON.stringify(caja.json)}`);
    const m1id = m1.json.booking.id;
    const pend = (caja.json?.porCobrar ?? []).find((p) => p.bookingId === m1id);
    ok("la cita manual está por cobrar, con Memo y su precio", pend?.barbero === "Memo" && pend?.precioCents === 25000, JSON.stringify(pend ?? null));

    const conf = await api("/api/caja/config", {
      method: "PUT",
      body: { comisionPorDefecto: 50, comisiones: { [tono.id]: 40 }, propinaAlBarbero: true },
    });
    ok("comisiones: 50% general y 40% para Toño", conf.status === 200, `status=${conf.status}`);

    const c1 = await api("/api/caja/cobros", {
      method: "POST",
      body: { bookingId: m1id, montoCents: 25000, propinaCents: 5000, metodo: "efectivo" },
    });
    if (c1.status === 201) cobros.push(c1.json.cobro.id);
    ok("cobrar la cita: toma barbero y servicio de la cita", c1.status === 201 && c1.json?.cobro?.barbero === "Memo" && c1.json?.cobro?.concepto === "Corte", `status=${c1.status} ${JSON.stringify(c1.json)}`);
    const otra = await api("/api/caja/cobros", { method: "POST", body: { bookingId: m1id, montoCents: 25000, metodo: "efectivo" } });
    if (otra.status === 201) cobros.push(otra.json.cobro.id);
    ok("la misma cita no se cobra dos veces (409)", otra.status === 409, `status=${otra.status}`);
    const c2 = await api("/api/caja/cobros", {
      method: "POST",
      body: { barberoId: tono.id, concepto: "Cera", montoCents: 12000, metodo: "tarjeta" },
    });
    if (c2.status === 201) cobros.push(c2.json.cobro.id);
    ok("venta suelta de Toño", c2.status === 201, `status=${c2.status} ${JSON.stringify(c2.json)}`);
    const mala = await api("/api/caja/cobros", { method: "POST", body: { montoCents: -5, metodo: "efectivo" } });
    ok("un monto negativo se rechaza", mala.status === 400 || mala.status === 422, `status=${mala.status}`);

    caja = await api(q);
    const r = caja.json?.resumen;
    const fila = (n) => r?.barberos?.find((f) => f.nombre === n);
    ok("Memo: $250 de venta, $50 de propina, se le paga $175", fila("Memo")?.ventasCents === 25000 && fila("Memo")?.propinasCents === 5000 && fila("Memo")?.pagarCents === 17500, JSON.stringify(fila("Memo")));
    ok("Toño al 40%: de $120 se le pagan $48", fila("Toño")?.pagarCents === 4800, JSON.stringify(fila("Toño")));
    ok("totales: $420 cobrados ($300 efectivo, $120 tarjeta)", r?.totalCents === 42000 && r?.porMetodo?.efectivo === 30000 && r?.porMetodo?.tarjeta === 12000, JSON.stringify(r?.porMetodo));
    ok("la cita cobrada ya no está por cobrar", !(caja.json?.porCobrar ?? []).some((p) => p.bookingId === m1id));
    if (sql) {
      const [b] = await sql`select status from booking where id = ${m1id}`;
      ok("en la BD la cita quedó realizada", b?.status === "realizada", JSON.stringify(b));
    }
  }

  if (encendido("VUELVE_POR_TU_CORTE") && sql) {
    console.log("\n== Vuelve por tu corte ==");
    const put = await api("/api/settings/vuelve", {
      method: "PUT",
      body: { activo: true, semanas: 3, texto: "Hola {nombre} 💈 ya van {semanas} semanas de tu último corte{barbero}. ¿Te apartamos lugar?", plantillaId: null },
    });
    ok("se enciende «Vuelve por tu corte» a las 3 semanas", put.status === 200, `status=${put.status} ${JSON.stringify(put.json)}`);

    const OTRO = "5214627300002";
    await api("/api/dev/wa-mock/inbound", {
      method: "POST",
      body: { phoneNumberId: PN, from: OTRO, name: "Beto Vuelve", text: "gracias, quedó bien", waMessageId: `wamid.e2e.barb.vuelve.${CORRIDA}` },
    });
    let conv2 = null;
    await until(async () => {
      conv2 = ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.contact?.phone === "524627300002") ?? null;
      return conv2;
    });
    ok("hay conversación del cliente que no ha vuelto", Boolean(conv2));
    if (conv2) {
      const [{ organization_id: org }] = await sql`select organization_id from conversation where id = ${conv2.id}`;
      const hace = new Date(Date.now() - (21 * 86400000 + 3600000));
      const haceOtro = new Date(hace.getTime() - 60000);
      const idVuelve = `bk_e2e_vuelve_${CORRIDA}`;
      const idConCita = `bk_e2e_vuelve_b_${CORRIDA}`;
      await sql`insert into booking (id, organization_id, kind, status, source, contact_id, conversation_id, scheduled_at, duration_minutes, barbero_id, servicio_id, is_test)
                values (${idVuelve}, ${org}, 'session', 'realizada', 'manual', ${conv2.contact.id}, ${conv2.id}, ${hace}, 30, ${tono.id}, ${corte.id}, false)`;
      // El primer cliente también se cortó hace 3 semanas, pero YA tiene cita mañana: a él no.
      await sql`insert into booking (id, organization_id, kind, status, source, contact_id, conversation_id, scheduled_at, duration_minutes, is_test)
                values (${idConCita}, ${org}, 'session', 'realizada', 'manual', ${conv.contact.id}, ${conv.id}, ${haceOtro}, 30, false)`;
      created.push(idVuelve, idConCita);

      const antes = (await outbox()).length;
      const t = await api("/api/dev/tanda?que=vuelve", { method: "POST" });
      ok("la pasada le escribe al que no ha vuelto", (t.json?.enviados ?? 0) >= 1, JSON.stringify(t.json));
      const msj = (await outbox()).slice(antes).map((m) => JSON.stringify(m.body));
      ok("el mensaje dice las semanas y con quién", msj.some((b) => b.includes("Beto") && b.includes("3 semanas de tu último corte con Toño")), msj.join(" | "));
      const [{ n: alConCita }] = await sql`select count(*)::int as n from agencia_vuelve_envio where contact_id = ${conv.contact.id} and corte_en = ${haceOtro}`;
      ok("al que ya tiene cita no se le escribe", alConCita === 0);
      const envios = (await api("/api/settings/vuelve")).json?.envios ?? [];
      ok("la bitácora lo muestra enviado", envios.some((e) => e.contacto === "Beto Vuelve" && e.estado === "enviado"), JSON.stringify(envios.slice(0, 2)));
      const t2 = await api("/api/dev/tanda?que=vuelve", { method: "POST" });
      ok("una segunda pasada no lo repite", t2.json?.enviados === 0, JSON.stringify(t2.json));
    }
    await api("/api/settings/vuelve", { method: "PUT", body: { ...put.json?.config, activo: false } });
  }

  if (encendido("RESUMEN_TRASPASO")) {
    console.log("\n== Paso a persona: resumen para quien atiende ==");
    const put = await api("/api/settings/resumen-traspaso", { method: "PUT", body: { activo: true, avisarDueno: false, telefonoDueno: "" } });
    ok("se enciende el resumen", put.status === 200, `status=${put.status} ${JSON.stringify(put.json)}`);
    // Arranca con la IA encendida (una corrida anterior pudo dejarla traspasada).
    await api(`/api/conversations/${conv.id}`, { method: "PATCH", body: { reactivate: true } });
    const h = await bot("/api/bot/handoff", { method: "POST", body: { conversationId: conv.id, reason: "solicitud_cliente" } });
    ok("el agente pasa la conversación a una persona", h.status === 200, `status=${h.status} ${JSON.stringify(h.json)}`);
    let res = null;
    await until(async () => {
      res = (await api(`/api/conversations/${conv.id}/resumen`)).json;
      return res?.resumen;
    }, 30000);
    ok("se arma el resumen solo, arriba del chat", Boolean(res?.resumen?.resumen?.quiere), JSON.stringify(res));
    await api(`/api/conversations/${conv.id}`, { method: "PATCH", body: { reactivate: true } });
  }

  if (encendido("CONTADOR_MENSAJES")) {
    console.log("\n== Contador de mensajes ==");
    const m = await api("/api/results/mensajes");
    ok("Resultados → Mensajes responde", m.status === 200, `status=${m.status}`);
  }

  if (encendido("RESERVAS_EN_LINEA") && AGENDA) {
    console.log("\n== Reservas en línea (página pública, sin sesión) ==");
    // Un contexto SIN la sesión del operador: así entra un cliente cualquiera.
    const anon = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "es-MX" });
    const ipFalsa = `10.77.${CORRIDA % 250}.${Math.floor(Math.random() * 250)}`;
    const pub = async (path, body) => {
      const r = await anon.request.fetch(`${BASE}${path}`, {
        method: body ? "POST" : "GET",
        headers: { "content-type": "application/json", "x-forwarded-for": ipFalsa },
        data: body,
        failOnStatusCode: false,
      });
      let json = null;
      try {
        json = await r.json();
      } catch {
        /* sin cuerpo */
      }
      return { status: r.status(), json };
    };
    const tel = (n) => `81 7${String(CORRIDA).slice(-3)} ${String(n).padStart(4, "0")}`;
    const idDe = (t) => `52${t.replace(/\D/g, "")}`;

    const info = await pub("/api/reservar");
    ok("la página pública da servicios y barberos", info.status === 200 && info.json?.servicios?.some((s) => s.name === "Corte") && info.json?.barberos?.some((b) => b.name === "Memo"), `status=${info.status}`);
    ok("no expone teléfonos ni clientes", !/phone|telefono|contact/i.test(JSON.stringify(info.json ?? {})));

    const libres = (await pub(`/api/reservar/horarios?barberoId=${memo.id}`)).json?.horarios ?? [];
    ok("hay horas libres con Memo y todas son de Memo", libres.length > 0 && libres.every((x) => x.barbero?.id === memo.id), `n=${libres.length}`);
    // La última hora libre: lejos de las que usa el resto de la corrida.
    const hora = libres[libres.length - 1];
    if (hora) {
      const r1 = await pub("/api/reservar", { servicioId: corte.id, barberoId: memo.id, startUtc: hora.startUtc, nombre: "Lalo Reserva", telefono: tel(1) });
      ok("el cliente aparta su cita sin cuenta", r1.status === 201 && r1.json?.cita?.barbero === "Memo", `status=${r1.status} ${JSON.stringify(r1.json)}`);
      if (r1.json?.cita?.id) created.push(r1.json.cita.id);

      const r2 = await pub("/api/reservar", { servicioId: corte.id, barberoId: memo.id, startUtc: hora.startUtc, nombre: "Otro Cliente", telefono: tel(2) });
      ok("la misma hora con el mismo barbero ya no se puede (409)", r2.status === 409 && r2.json?.error?.code === "ocupado", `status=${r2.status}`);
      const tras = (await pub(`/api/reservar/horarios?barberoId=${memo.id}`)).json?.horarios ?? [];
      ok("esa hora desaparece de la página", !tras.some((x) => x.startUtc === hora.startUtc));

      if (sql && r1.json?.cita?.id) {
        const [b] = await sql`select b.status, b.barbero_id, b.servicio_id, b.notes, c.wa_identity, c.notes as cnotes
                               from booking b join contact c on c.id = b.contact_id where b.id = ${r1.json.cita.id}`;
        ok("en la BD: cita agendada con Memo, Corte y el cliente por su WhatsApp", b?.status === "agendada" && b?.barbero_id === memo.id && b?.servicio_id === corte.id && b?.wa_identity === idDe(tel(1)), JSON.stringify(b));
        ok("la cita dice que se reservó en línea", /Reservó en línea/.test(b?.notes ?? ""));
      }

      // Tope de citas por venir por cliente.
      const otras = tras.filter((x) => x.startUtc !== hora.startUtc).slice(-2);
      if (otras.length === 2) {
        const r3 = await pub("/api/reservar", { servicioId: corte.id, barberoId: memo.id, startUtc: otras[0].startUtc, nombre: "Lalo Reserva", telefono: tel(1) });
        if (r3.json?.cita?.id) created.push(r3.json.cita.id);
        const r4 = await pub("/api/reservar", { servicioId: corte.id, barberoId: memo.id, startUtc: otras[1].startUtc, nombre: "Lalo Reserva", telefono: tel(1) });
        if (r4.json?.cita?.id) created.push(r4.json.cita.id);
        ok("un mismo cliente no aparta más de 2 citas por venir", r3.status === 201 && r4.status === 409 && r4.json?.error?.code === "muchas_citas", `r3=${r3.status} r4=${r4.status}`);
      }
    }

    const mal = await pub("/api/reservar", { servicioId: corte.id, barberoId: null, startUtc: libres[0]?.startUtc ?? new Date().toISOString(), nombre: "Sin Tel", telefono: "123" });
    ok("un teléfono inválido se rechaza", mal.status === 422 || mal.status === 400, `status=${mal.status}`);
    const bot1 = await pub("/api/reservar", { servicioId: corte.id, barberoId: null, startUtc: libres[0]?.startUtc ?? new Date().toISOString(), nombre: "Bot Spam", telefono: tel(9), sitio: "http://spam" });
    let nBot = 0;
    if (sql) [{ n: nBot }] = await sql`select count(*)::int as n from contact where wa_identity = ${idDe(tel(9))}`;
    ok("la trampa para bots finge éxito pero no agenda nada", bot1.status === 201 && !bot1.json?.cita && nBot === 0, `status=${bot1.status} n=${nBot}`);

    // La página, como la usa un cliente desde el celular.
    const p = await anon.newPage();
    await p.goto(`${BASE}/reservar`, { waitUntil: "networkidle" });
    await p.locator('[data-servicio="Corte"]').click({ timeout: 30000 });
    await p.locator('[data-barbero="El que esté libre"]').click();
    const primera = p.locator("[data-hora]").first();
    ok("la página muestra días y horas", await until(async () => (await primera.count()) > 0));
    if ((await primera.count()) > 0) {
      await primera.click();
      await p.getByLabel("Tu nombre").fill("Pepe Página");
      await p.getByLabel("Tu WhatsApp").fill(tel(3));
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/reservar.png`, fullPage: true });
      await p.getByRole("button", { name: "Apartar mi cita" }).click();
      ok("la página confirma la cita", await until(async () => (await p.locator("[data-reservar-listo]").count()) > 0));
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/reservar-listo.png`, fullPage: true });
      if (sql) {
        const filas = await sql`select b.id from booking b join contact c on c.id = b.contact_id where c.wa_identity = ${idDe(tel(3))} and b.status = 'agendada'`;
        ok("la cita de la página quedó en la agenda", filas.length === 1);
        created.push(...filas.map((f) => f.id));
      }
    }
    await anon.close();
  }

  let frecuente = null;
  if (encendido("CLIENTES_FRECUENTES") && AGENDA && sql) {
    console.log("\n== Clientes frecuentes ==");
    const num = `5214627${String(CORRIDA).slice(-6)}`;
    await api("/api/dev/wa-mock/inbound", {
      method: "POST",
      body: { phoneNumberId: PN, from: num, name: "Chuy Frecuente", text: "hola", waMessageId: `wamid.e2e.barb.frec.${CORRIDA}` },
    });
    let conv3 = null;
    await until(async () => {
      conv3 = ((await api("/api/conversations")).json?.conversations ?? []).find((c) => c.contact?.name === "Chuy Frecuente" && c.contact?.phone === `52${num.slice(3)}`) ?? null;
      return conv3;
    });
    ok("hay un cliente para el historial", Boolean(conv3));
    if (conv3) {
      frecuente = conv3.contact;
      const [{ organization_id: org }] = await sql`select organization_id from conversation where id = ${conv3.id}`;
      // Tres cortes con Memo: hace 63, 42 y 25 días (viene cada ~19 días) y sin cita: ya le toca.
      for (const [i, dias] of [63, 42, 25].entries()) {
        const id = `bk_e2e_frec_${i}_${CORRIDA}`;
        const en = new Date(Date.now() - dias * 86400000);
        await sql`insert into booking (id, organization_id, kind, status, source, contact_id, conversation_id, scheduled_at, duration_minutes, barbero_id, servicio_id, is_test)
                  values (${id}, ${org}, 'session', 'realizada', 'manual', ${conv3.contact.id}, ${conv3.id}, ${en}, 30, ${memo.id}, ${corte.id}, false)`;
        created.push(id);
      }
      const h = await api(`/api/contacts/${conv3.contact.id}/historial`);
      const p = h.json?.perfil;
      ok("la ficha cuenta 3 visitas, con Memo, cada ~19 días", h.status === 200 && p?.visitas === 3 && p?.barberoFavorito === "Memo" && p?.cadaDias === 19, JSON.stringify(p));
      ok("la ficha dice que ya le toca y estima lo que ha dejado ($750)", p?.estado === "le_toca" && p?.gastoCents === 75000 && p?.gastoEstimado === true, JSON.stringify(p));
      ok("la ficha trae sus últimas visitas", (h.json?.ultimas ?? []).length === 3);
      const l = await api("/api/frecuentes?filtro=le_toca");
      ok("sale en «Ya les toca»", l.status === 200 && (l.json?.clientes ?? []).some((c) => c.contactId === conv3.contact.id), `status=${l.status}`);
      ok("los totales lo cuentan", (l.json?.totales?.leToca ?? 0) >= 1, JSON.stringify(l.json?.totales));
      const f = await api("/api/frecuentes?filtro=frecuentes");
      ok("con 3 visitas aún no es «frecuente»", !(f.json?.clientes ?? []).some((c) => c.contactId === conv3.contact.id));
      const ajena = await api("/api/contacts/ct_no_existe/historial");
      ok("un contacto ajeno no trae historial", ajena.status === 200 && ajena.json?.perfil === null);
    }
  }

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

  if (encendido("CAJA")) {
    await page.goto(`${BASE}/caja`, { waitUntil: "domcontentloaded" });
    ok("el menú tiene Caja", await until(async () => (await page.locator('a[href="/caja"]').count()) > 0));
    ok("la Caja muestra el corte por barbero", await until(async () => (await page.locator('[data-barbero="Memo"]').count()) > 0));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/caja.png`, fullPage: true });
  }
  if (encendido("VUELVE_POR_TU_CORTE")) {
    await page.goto(`${BASE}/settings/calendar`, { waitUntil: "domcontentloaded" });
    ok("Ajustes → Horario tiene «Vuelve por tu corte»", await until(async () => (await page.locator("[data-vuelve]").count()) > 0));
    if (encendido("RESERVAS_EN_LINEA")) {
      ok("Ajustes → Horario tiene el link de reservas", await until(async () => (await page.locator("[data-reservas-card]").getByText("/reservar").count()) > 0));
    }
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/vuelve.png`, fullPage: true });
  }
  if (frecuente) {
    await page.goto(`${BASE}/contacts`, { waitUntil: "domcontentloaded" });
    ok("Contactos tiene el acceso a Frecuentes", await until(async () => (await page.locator("[data-link-frecuentes]").count()) > 0));
    await page.goto(`${BASE}/contacts/frecuentes`, { waitUntil: "domcontentloaded" });
    ok("Frecuentes → «Ya les toca» lista al cliente", await until(async () => (await page.locator(`[data-cliente="${frecuente.name}"]`).count()) > 0));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/frecuentes.png`, fullPage: true });
    await page.goto(`${BASE}/inbox?contact=${frecuente.id}`, { waitUntil: "domcontentloaded" });
    ok("la ficha de la Bandeja muestra sus visitas", await until(async () => (await page.locator("[data-ficha-visitas] [data-visitas=\"3\"]").count()) > 0));
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/ficha-visitas.png` });
  }
}

try {
  await main();
} catch (err) {
  failures++;
  console.log(`  FAIL excepción: ${err?.stack ?? err}`);
} finally {
  for (const id of cobros) await api(`/api/caja/cobros/${id}`, { method: "DELETE" });
  await Promise.all(created.map((id) => api(`/api/bookings/${id}`, { method: "PATCH", body: { action: "cancel" } })));
  // Las cobradas (realizadas) o las de hace semanas pueden no cancelarse por la API: que no estorben a la siguiente corrida.
  if (sql && created.length) await sql`update booking set status = 'cancelada' where id in ${sql(created)}`.catch(() => {});
  await sql?.end().catch(() => {});
  await browser.close();
  console.log(`\n${checks - failures}/${checks} comprobaciones OK`);
  process.exit(failures ? 1 : 0);
}
