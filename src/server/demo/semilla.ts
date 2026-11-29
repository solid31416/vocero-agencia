import { eq, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { addDaysISO, todayInTz, weekdayKeyOf, zonedWallClockToUtc } from "@/lib/time/slots";
import { upsertSettings, type WeeklyHours } from "@/server/agenda/settings";
import { getBranding, saveBranding } from "@/server/branding";
import { asegurarTablas as tablasCaja, cajaCobro } from "@/server/caja/store";

/**
 * Barbería — los datos de la DEMO. Una barbería inventada con tres barberos,
 * sus servicios, ~30 clientes con historia (frecuentes, a los que ya les toca,
 * los que se están perdiendo, nuevos), citas de hoy y de la semana, cobros en
 * Caja y unos chats donde el agente agenda solo.
 *
 * Todo es ficticio: los teléfonos son 52 000 000 00NN (no existen) y las
 * fechas se calculan desde HOY, así la demo siempre se ve viva. Un generador
 * con semilla fija hace que cada reinicio quede igual.
 *
 * SOLO para la instancia de demostración (`DEMO=on`): `borrarTodo` vacía los
 * clientes, chats, citas, barberos y servicios del negocio.
 */

const TZ = "America/Mexico_City";
const DIA_MS = 86_400_000;

export const NOMBRE_DEMO = "Barbería El Clásico";

const HORARIO: WeeklyHours = {
  tue: [{ start: "10:00", end: "20:00" }],
  wed: [{ start: "10:00", end: "20:00" }],
  thu: [{ start: "10:00", end: "20:00" }],
  fri: [{ start: "10:00", end: "20:00" }],
  sat: [{ start: "09:00", end: "20:00" }],
  sun: [{ start: "10:00", end: "15:00" }],
};

const BARBEROS = [
  { id: "brb_demo_tono", name: "Toño", description: "Cortes clásicos y navaja" },
  { id: "brb_demo_memo", name: "Memo", description: "Fades y barba" },
  { id: "brb_demo_rafa", name: "Rafa", description: "Diseños y cortes de niño" },
] as const;

const SERVICIOS = [
  { id: "srv_demo_corte", name: "Corte de cabello", priceCents: 20000, durationMinutes: 30, peso: 50 },
  { id: "srv_demo_combo", name: "Corte y barba", priceCents: 30000, durationMinutes: 50, peso: 25 },
  { id: "srv_demo_barba", name: "Barba", priceCents: 15000, durationMinutes: 20, peso: 10 },
  { id: "srv_demo_nino", name: "Corte de niño", priceCents: 15000, durationMinutes: 30, peso: 10 },
  { id: "srv_demo_ceja", name: "Diseño de ceja", priceCents: 5000, durationMinutes: 10, peso: 5 },
] as const;

const NOMBRES = [
  "Luis Hernández", "Carlos Ramírez", "Jorge Martínez", "Pedro Sánchez", "Miguel Torres",
  "Alejandro Flores", "Diego Morales", "Fernando Cruz", "Ricardo Reyes", "Javier Ortiz",
  "Andrés Castillo", "Roberto Jiménez", "Daniel Vargas", "Óscar Mendoza", "Raúl Guerrero",
  "Sergio Ríos", "Arturo Medina", "Eduardo Aguilar", "Héctor Navarro", "Iván Domínguez",
  "Emilio Herrera", "Santiago Peña", "Mateo Salinas", "Gael Cortés", "Leonardo Ibarra",
  "Rodrigo Campos", "Tomás Vega", "Adrián Rosales", "Hugo Fuentes", "Kevin Lara",
  "Bruno Escobar", "Julián Cervantes",
];

type Tipo = "frecuente" | "al_dia" | "le_toca" | "perdido" | "nuevo";

/** Qué historia tiene cada cliente (por posición en NOMBRES). */
function tipoDe(i: number): Tipo {
  if (i < 10) return "frecuente";
  if (i < 16) return "le_toca";
  if (i < 20) return "perdido";
  if (i < 26) return "nuevo";
  return "al_dia";
}

/** Generador con semilla (mulberry32): mismo reinicio, mismos datos. */
function azar(semilla: number) {
  let a = semilla >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    r,
    entre: (min: number, max: number) => min + Math.floor(r() * (max - min + 1)),
    uno: <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!,
    pesado: <T extends { peso: number }>(xs: readonly T[]): T => {
      let x = r() * xs.reduce((s, i) => s + i.peso, 0);
      for (const i of xs) if ((x -= i.peso) < 0) return i;
      return xs[0]!;
    },
  };
}

const telefono = (i: number) => `5200000000${String(i + 1).padStart(2, "0")}`;
const contactoId = (i: number) => `ct_demo_${String(i + 1).padStart(2, "0")}`;

/** Las tablas de los módulos que guardan cosas de clientes (no las de configuración). */
const TABLAS_MODULOS = [
  "agencia_caja_cobro",
  "agencia_recordatorio_respuesta",
  "agencia_recordatorio_envio",
  "agencia_vuelve_envio",
  "agencia_resumen_traspaso",
  "agencia_cobro_mensaje",
];

/** Vacía clientes, chats, citas, cobros, barberos y servicios del negocio. */
export async function borrarTodo(organizationId: string): Promise<void> {
  const db = getDb();
  for (const t of TABLAS_MODULOS) {
    const [{ existe }] = (await db.execute(sql`select to_regclass(${t}) is not null as existe`)) as unknown as [
      { existe: boolean },
    ];
    if (existe) await db.execute(sql`delete from ${sql.identifier(t)} where organization_id = ${organizationId}`);
  }
  await db.delete(schema.booking).where(eq(schema.booking.organizationId, organizationId));
  // Chats, mensajes y leads se van con el contacto (ON DELETE CASCADE).
  await db.delete(schema.contact).where(eq(schema.contact.organizationId, organizationId));
  await db.delete(schema.barbero).where(eq(schema.barbero.organizationId, organizationId));
  await db.delete(schema.servicio).where(eq(schema.servicio.organizationId, organizationId));
}

type Cita = typeof schema.booking.$inferInsert;
type Cobro = typeof cajaCobro.$inferInsert;

/** Siembra la barbería de ejemplo con fechas desde `ahora`. */
export async function sembrar(organizationId: string, ahora = new Date()): Promise<{ citas: number; clientes: number }> {
  const db = getDb();
  const rnd = azar(20261128);

  const marca = await getBranding(organizationId);
  await saveBranding(organizationId, { ...marca, name: NOMBRE_DEMO, accent: "#b45309", currency: "MXN" });
  await upsertSettings(organizationId, {
    weeklyHours: HORARIO,
    slotMinutes: 30,
    minNoticeHours: 1,
    maxDaysAhead: 14,
    timezone: TZ,
  });

  await db.insert(schema.barbero).values(BARBEROS.map((b, i) => ({ ...b, organizationId, position: i })));
  await db.insert(schema.servicio).values(
    SERVICIOS.map(({ peso: _peso, ...s }, i) => ({ ...s, organizationId, position: i }))
  );
  await db.insert(schema.contact).values(
    NOMBRES.map((name, i) => ({
      id: contactoId(i),
      organizationId,
      name,
      nameSource: "manual" as const,
      phone: telefono(i),
      waIdentity: telefono(i),
      createdAt: new Date(ahora.getTime() - 150 * DIA_MS),
    }))
  );

  const hoy = todayInTz(ahora, TZ);
  const ocupado = new Set<string>();
  const citas: Cita[] = [];
  const cobros: Cobro[] = [];
  let n = 0;

  /** Una hora libre de ese barbero ese día (o null si el día está cerrado / lleno). */
  function hueco(dia: string, barberoId: string, desdeHora?: string): Date | null {
    const wd = weekdayKeyOf(dia, TZ);
    const iv = wd ? HORARIO[wd]?.[0] : undefined;
    if (!iv) return null;
    const [h0] = iv.start.split(":").map(Number) as [number];
    const [h1] = iv.end.split(":").map(Number) as [number];
    const opciones: string[] = [];
    for (let h = h0; h < h1; h++) for (const m of ["00", "30"]) opciones.push(`${String(h).padStart(2, "0")}:${m}`);
    const validas = desdeHora ? opciones.filter((o) => o >= desdeHora) : opciones;
    for (let intento = 0; intento < 12 && validas.length > 0; intento++) {
      const t = zonedWallClockToUtc(dia, rnd.uno(validas), TZ);
      if (t && !ocupado.has(`${barberoId}|${t.toISOString()}`)) {
        ocupado.add(`${barberoId}|${t.toISOString()}`);
        return t;
      }
    }
    return null;
  }

  /** El día abierto más cercano (hacia atrás) a `hace` días de hoy. */
  function diaAbierto(hace: number): string {
    for (let k = 0; k < 7; k++) {
      const d = addDaysISO(hoy, -(hace + k));
      const wd = weekdayKeyOf(d, TZ);
      if (wd && HORARIO[wd]) return d;
    }
    return addDaysISO(hoy, -hace);
  }

  function agregar(opts: {
    contacto: number;
    barberoId: string;
    servicio: (typeof SERVICIOS)[number];
    en: Date;
    status: "agendada" | "realizada";
    cobrar: boolean;
    ai?: boolean;
  }) {
    const id = `bk_demo_${String(++n).padStart(4, "0")}`;
    const ai = opts.ai ?? rnd.r() < 0.35;
    citas.push({
      id,
      organizationId,
      kind: "session",
      status: opts.status,
      source: ai ? "ai" : "manual",
      contactId: contactoId(opts.contacto),
      scheduledAt: opts.en,
      durationMinutes: opts.servicio.durationMinutes,
      barberoId: opts.barberoId,
      servicioId: opts.servicio.id,
      notes: ai ? "Agendó el agente por WhatsApp." : null,
      isTest: false,
      createdAt: new Date(opts.en.getTime() - rnd.entre(1, 6) * DIA_MS),
    });
    if (opts.cobrar) {
      const propina = rnd.r() < 0.4 ? rnd.uno([2000, 3000, 5000]) : 0;
      cobros.push({
        id: `cob_demo_${String(n).padStart(4, "0")}`,
        organizationId,
        bookingId: id,
        barberoId: opts.barberoId,
        servicioId: opts.servicio.id,
        concepto: opts.servicio.name,
        contacto: NOMBRES[opts.contacto]!,
        montoCents: opts.servicio.priceCents,
        propinaCents: propina,
        metodo: rnd.pesado([
          { m: "efectivo" as const, peso: 55 },
          { m: "tarjeta" as const, peso: 30 },
          { m: "transferencia" as const, peso: 15 },
        ]).m,
        cobradoEn: new Date(opts.en.getTime() + opts.servicio.durationMinutes * 60_000),
      });
    }
  }

  // ── El historial de cada cliente ──
  const favorito = NOMBRES.map(() => rnd.uno(BARBEROS).id);
  const servicioFav = NOMBRES.map(() => rnd.pesado(SERVICIOS));
  NOMBRES.forEach((_, i) => {
    const tipo = tipoDe(i);
    const ritmo = tipo === "frecuente" ? rnd.entre(14, 21) : rnd.entre(21, 35);
    // Cuántos días hace su última visita, según su historia.
    const ultima =
      tipo === "frecuente" || tipo === "al_dia"
        ? rnd.entre(1, Math.max(2, ritmo - 3))
        : tipo === "le_toca"
          ? rnd.entre(ritmo + 6, 2 * ritmo - 2)
          : tipo === "perdido"
            ? rnd.entre(2 * ritmo + 10, 2 * ritmo + 40)
            : rnd.entre(2, 15);
    const visitas = tipo === "nuevo" ? 1 : tipo === "frecuente" ? rnd.entre(6, 9) : rnd.entre(2, 4);
    for (let v = 0; v < visitas; v++) {
      const hace = ultima + v * ritmo + rnd.entre(-2, 2);
      if (hace < 1 || hace > 365) continue;
      const barberoId = rnd.r() < 0.8 ? favorito[i]! : rnd.uno(BARBEROS).id;
      const en = hueco(diaAbierto(hace), barberoId);
      if (!en) continue;
      const servicio = rnd.r() < 0.75 ? servicioFav[i]! : rnd.pesado(SERVICIOS);
      agregar({ contacto: i, barberoId, servicio, en, status: "realizada", cobrar: rnd.r() < 0.92 });
    }
  });

  // ── Las dos semanas pasadas, con movimiento: más visitas de los que vienen
  // seguido (no cambian a quién «ya le toca») y clientes de paso que se cobran
  // en Caja sin cita ni contacto.
  const deCasa = NOMBRES.map((_, i) => i).filter((i) => ["frecuente", "al_dia"].includes(tipoDe(i)));
  for (let hace = 1; hace <= 14; hace++) {
    const dia = addDaysISO(hoy, -hace);
    const wd = weekdayKeyOf(dia, TZ);
    if (!wd || !HORARIO[wd]) continue;
    for (let k = rnd.entre(3, 5); k > 0; k--) {
      const c = rnd.uno(deCasa);
      const barberoId = rnd.r() < 0.8 ? favorito[c]! : rnd.uno(BARBEROS).id;
      const en = hueco(dia, barberoId);
      if (en) agregar({ contacto: c, barberoId, servicio: servicioFav[c]!, en, status: "realizada", cobrar: true });
    }
    for (let k = rnd.entre(2, 5); k > 0; k--) {
      const servicio = rnd.pesado(SERVICIOS);
      const barberoId = rnd.uno(BARBEROS).id;
      const en = zonedWallClockToUtc(dia, `${rnd.entre(10, 18)}:${rnd.uno(["05", "20", "40", "50"])}`, TZ)!;
      cobros.push({
        id: `cob_demo_paso_${hace}_${k}`,
        organizationId,
        bookingId: null,
        barberoId,
        servicioId: servicio.id,
        concepto: servicio.name,
        contacto: null,
        montoCents: servicio.priceCents,
        propinaCents: rnd.r() < 0.3 ? 2000 : 0,
        metodo: rnd.r() < 0.7 ? "efectivo" : "tarjeta",
        cobradoEn: en,
      });
    }
  }

  // ── Hoy y los próximos días (solo los que vienen seguido; los demás «ya les toca») ──
  // La mitad de los nuevos todavía no reserva otra vez: así se ven en «Nuevos».
  const conCita = NOMBRES.map((_, i) => i).filter((i) => ["frecuente", "al_dia"].includes(tipoDe(i)) || (tipoDe(i) === "nuevo" && i < 23));
  const yaAgendado = new Set<number>();

  // Las citas que cuentan los chats de abajo, primero (para que su hora sea suya).
  const manana = addDaysISO(hoy, weekdayKeyOf(addDaysISO(hoy, 1), TZ) === "mon" ? 2 : 1);
  const citaChat = zonedWallClockToUtc(manana, "12:00", TZ)!;
  ocupado.add(`brb_demo_memo|${citaChat.toISOString()}`);
  agregar({ contacto: 0, barberoId: "brb_demo_memo", servicio: SERVICIOS[0], en: citaChat, status: "agendada", cobrar: false, ai: true });
  yaAgendado.add(0);

  for (let d = 0; d <= 6; d++) {
    const dia = addDaysISO(hoy, d);
    const porDia = d === 0 ? 12 : rnd.entre(6, 10);
    for (let k = 0; k < porDia; k++) {
      const libres = conCita.filter((c) => !yaAgendado.has(c));
      if (libres.length === 0) break;
      const c = rnd.uno(libres);
      const barberoId = rnd.r() < 0.75 ? favorito[c]! : rnd.uno(BARBEROS).id;
      const en = hueco(dia, barberoId);
      if (!en) continue;
      const pasada = en.getTime() + 30 * 60_000 < ahora.getTime();
      // De hoy: lo que ya pasó se cobró, salvo un par que quedan «por cobrar».
      const porCobrar = pasada && k % 5 === 0;
      agregar({
        contacto: c,
        barberoId,
        servicio: rnd.r() < 0.75 ? servicioFav[c]! : rnd.pesado(SERVICIOS),
        en,
        status: pasada && !porCobrar ? "realizada" : "agendada",
        cobrar: pasada && !porCobrar,
      });
      // Una cita por venir por cliente; las de hoy que ya pasaron no lo apartan.
      if (!pasada) yaAgendado.add(c);
    }
  }

  for (let i = 0; i < citas.length; i += 200) await db.insert(schema.booking).values(citas.slice(i, i + 200));
  await tablasCaja();
  for (let i = 0; i < cobros.length; i += 200) await db.insert(cajaCobro).values(cobros.slice(i, i + 200));

  await sembrarChats(organizationId, ahora, citaChat);
  return { citas: citas.length, clientes: NOMBRES.length };
}

/* ── Los chats: lo que el dueño ve al abrir la Bandeja ── */

type Linea = { de: "cliente" | "agente" | "equipo" | "plantilla"; texto: string; haceMin: number };

async function sembrarChats(organizationId: string, ahora: Date, citaChat: Date): Promise<void> {
  const db = getDb();
  const hora = (d: Date) =>
    new Intl.DateTimeFormat("es-MX", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true }).format(d);
  const dia = (d: Date) =>
    new Intl.DateTimeFormat("es-MX", { timeZone: TZ, weekday: "long" }).format(d);

  const chats: { contacto: number; lineas: Linea[]; noLeidos: number; traspaso?: boolean }[] = [
    {
      contacto: 0,
      noLeidos: 0,
      lineas: [
        { de: "cliente", texto: `Hola, ¿tienen lugar el ${dia(citaChat)} para corte?`, haceMin: 95 },
        { de: "agente", texto: `¡Hola Luis! 💈 El ${dia(citaChat)} tengo libre con Toño a las 11:00 y a las 4:30 pm, y con Memo a las ${hora(citaChat)}. ¿Cuál te acomoda?`, haceMin: 94 },
        { de: "cliente", texto: `Con Memo a las ${hora(citaChat)}`, haceMin: 90 },
        { de: "agente", texto: `Listo ✅ Quedó tu Corte de cabello con Memo el ${dia(citaChat)} a las ${hora(citaChat)}. Un día antes te mando recordatorio. ¡Te esperamos!`, haceMin: 89 },
        { de: "cliente", texto: "Gracias 🙌", haceMin: 88 },
      ],
    },
    {
      contacto: 26,
      noLeidos: 1,
      lineas: [
        { de: "cliente", texto: "Buenas, ¿cuánto cuesta corte y barba?", haceMin: 40 },
        { de: "agente", texto: "¡Hola! Corte y barba está en $300 y dura unos 50 minutos. ¿Te aparto lugar? 💈", haceMin: 39 },
        { de: "cliente", texto: "Sí, el sábado en la tarde se puede?", haceMin: 12 },
      ],
    },
    {
      contacto: 12,
      noLeidos: 1,
      lineas: [
        { de: "plantilla", texto: "Hola Daniel 💈 ya van 5 semanas de tu último corte con Toño. ¿Te apartamos lugar esta semana?", haceMin: 300 },
        { de: "cliente", texto: "Simón, el jueves temprano porfa", haceMin: 25 },
      ],
    },
    {
      contacto: 3,
      noLeidos: 1,
      traspaso: true,
      lineas: [
        { de: "cliente", texto: "Quiero un diseño en la ceja y unas líneas a los lados, ¿se puede?", haceMin: 70 },
        { de: "agente", texto: "¡Claro! Eso lo ve directo Rafa para decirte cómo queda y cuánto. Te paso con él 👌", haceMin: 69 },
      ],
    },
    {
      contacto: 1,
      noLeidos: 0,
      lineas: [
        { de: "plantilla", texto: "Hola Carlos 👋 te recordamos tu cita de mañana con Toño. ¿Confirmas?", haceMin: 60 * 20 },
        { de: "cliente", texto: "Confirmo", haceMin: 60 * 19 },
        { de: "agente", texto: "¡Gracias Carlos! Ahí te esperamos 💈", haceMin: 60 * 19 - 1 },
      ],
    },
    {
      contacto: 5,
      noLeidos: 0,
      lineas: [
        { de: "cliente", texto: "Muchas gracias, quedó muy bien el fade 🔥", haceMin: 60 * 26 },
        { de: "equipo", texto: "¡Gracias a ti Alejandro! Te esperamos en 3 semanitas 💈", haceMin: 60 * 25 },
      ],
    },
  ];

  let m = 0;
  for (const [k, chat] of chats.entries()) {
    const convId = `cv_demo_${k + 1}`;
    const ts = (min: number) => new Date(ahora.getTime() - min * 60_000);
    const ultimaEntrada = chat.lineas.filter((l) => l.de === "cliente").at(-1);
    const ultima = chat.lineas.at(-1)!;
    await db.insert(schema.conversation).values({
      id: convId,
      organizationId,
      contactId: contactoId(chat.contacto),
      lastInboundAt: ultimaEntrada ? ts(ultimaEntrada.haceMin) : null,
      lastMessageAt: ts(ultima.haceMin),
      unreadCount: chat.noLeidos,
      aiEnabled: !chat.traspaso,
      handoffAt: chat.traspaso ? ts(ultima.haceMin) : null,
      handoffReason: chat.traspaso ? "cliente" : null,
      createdAt: ts(chat.lineas[0]!.haceMin),
    });
    await db.insert(schema.message).values(
      chat.lineas.map((l) => {
        m++;
        const sale = l.de !== "cliente";
        return {
          id: `msg_demo_${String(m).padStart(3, "0")}`,
          organizationId,
          conversationId: convId,
          waMessageId: `wamid.demo.${organizationId}.${m}`,
          direction: sale ? ("out" as const) : ("in" as const),
          type: "text",
          text: l.texto,
          status: sale ? ("read" as const) : ("delivered" as const),
          aiGenerated: l.de === "agente",
          origin: l.de === "agente" ? ("ai" as const) : l.de === "plantilla" ? ("template" as const) : ("operator" as const),
          waTimestamp: ts(l.haceMin),
          createdAt: ts(l.haceMin),
        };
      })
    );
  }
}
