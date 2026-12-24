import {
  CalendarDays,
  ChartColumn,
  FileText,
  FlaskConical,
  Inbox,
  Kanban,
  ListChecks,
  Package,
  Settings,
  Sparkles,
  Users,
  type LucideIcon,
} from "lucide-react";
import { canConfigure } from "@/lib/auth/roles";

/**
 * #87 — El modelo del menú, separado del componente que lo pinta.
 *
 * Qué entradas existen lo deciden dos cosas que el nav de cliente no puede
 * leer solo: las banderas de la instancia (`AGENDA`, `CHANNELS`, `ATRIBUCION`,
 * que bajan por prop desde el servidor) y el rol de quien mira. Tenerlo aquí,
 * sin React, deja que una prueba unitaria afirme qué aparece y qué no sin
 * dibujar nada.
 */

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  /** Muestra el contador de no leídos (solo la Bandeja). */
  badge?: boolean;
};

export type NavGroup = {
  /** Encabezado pequeño; sin él, el grupo es una entrada suelta. */
  title?: string;
  items: NavItem[];
};

/** La única entrada que va abajo, separada del resto. */
export const SETTINGS_ITEM: NavItem = {
  href: "/settings",
  label: "Ajustes",
  icon: Settings,
};

/**
 * Grupos de la barra lateral, en el orden en que se leen: lo que se atiende
 * cada día, lo que configura al agente y, al final, cómo va el negocio.
 */
export function appNavGroups({
  agenda = false,
  pedidos = false,
  cotizaciones = false,
  role,
}: {
  /** Módulo de la agencia: «Pedidos» solo con la bandera PEDIDOS. */
  pedidos?: boolean;
  /** Módulo de la agencia: «Cotizaciones» solo con la bandera COTIZACIONES. */
  cotizaciones?: boolean;
  /** 015 — "Citas" solo existe si esta instancia encendió la agenda. */
  agenda?: boolean;
  /** #86 — La guía de inicio solo para quien puede configurar. */
  role?: string | null;
}): NavGroup[] {
  const trabajo: NavItem[] = [
    { href: "/inbox", label: "Bandeja", icon: Inbox, badge: true },
    { href: "/pipeline", label: "Pipeline", icon: Kanban },
    { href: "/contacts", label: "Contactos", icon: Users },
  ];
  // Citas va después de Contactos: es el paso siguiente de un trato, no una
  // sección aparte.
  if (agenda) trabajo.push({ href: "/bookings", label: "Citas", icon: CalendarDays });
  // Cotizaciones antes que Pedidos: es el orden de la venta.
  if (cotizaciones) trabajo.push({ href: "/cotizaciones", label: "Cotizaciones", icon: FileText });
  if (pedidos) trabajo.push({ href: "/pedidos", label: "Pedidos", icon: Package });

  const agente: NavItem[] = [];
  // Un miembro del equipo no puede hacer ninguno de los pasos de la guía.
  if (canConfigure(role)) {
    agente.push({ href: "/onboarding", label: "Guía de inicio", icon: ListChecks });
  }
  agente.push(
    { href: "/agent", label: "Agente", icon: Sparkles },
    { href: "/lab", label: "Laboratorio", icon: FlaskConical }
  );

  return [
    { title: "Trabajo", items: trabajo },
    { title: "Agente", items: agente },
    // 019 — Se mide al final: primero se atiende y se organiza.
    { items: [{ href: "/results", label: "Resultados", icon: ChartColumn }] },
  ];
}

export type SettingsLink = { href: string; label: string };

export type SettingsSection = {
  title: string;
  links: SettingsLink[];
};

/**
 * Ajustes en tres secciones: por dónde entran los mensajes, qué hace el agente
 * con ellos y lo que es del negocio. Una pestaña por canal no escala; una
 * sección por canal, sí: cada canal nuevo cae en "Canales" sin tocar el resto.
 *
 * Instagram no tiene pantalla propia todavía: sus credenciales se guardan
 * por API (`/api/settings/instagram`). Cuando la tenga, va aquí tras
 * `CHANNELS`, igual que Messenger.
 */
export function settingsSections({
  agenda = false,
  atribucion = false,
  instagram = false,
  messenger = false,
  tiktok = false,
  api = false,
  seguimiento = false,
  cuenta = false,
  biblioteca = false,
  cotizaciones = false,
  pedidos = false,
}: {
  /** Módulo de la agencia: Ajustes → Cotizaciones, Vendedor y Reporte con la bandera COTIZACIONES. */
  cotizaciones?: boolean;
  /** Módulo de la agencia: Ajustes → Pedidos con la bandera PEDIDOS. */
  pedidos?: boolean;
  /** Módulo de la agencia: «Biblioteca» solo con la bandera BIBLIOTECA. */
  biblioteca?: boolean;
  /** Módulo de la agencia: «Tu cuenta → Contraseña» (el layout de Ajustes la enciende siempre). */
  cuenta?: boolean;
  /** Módulo de la agencia: «Seguimiento» solo con la bandera SEGUIMIENTO_AUTOMATICO. */
  seguimiento?: boolean;
  agenda?: boolean;
  /** 016 — "Anuncios" existe solo con la bandera ATRIBUCION. */
  atribucion?: boolean;
  /** 023 — "Instagram" solo si el canal está encendido con CHANNELS. */
  instagram?: boolean;
  /** 017 — "Messenger", igual. */
  messenger?: boolean;
  /** 022 — "TikTok", igual: solo con el canal en CHANNELS. */
  tiktok?: boolean;
  /** 069 — "API" solo con `API_V1=on` y para quien configura. */
  api?: boolean;
}): SettingsSection[] {
  const canales: SettingsLink[] = [];
  // 023 — "Estado" reúne todos los canales; con WhatsApp solo no aporta nada
  // que su pantalla no diga, así que no existe (ADR-001).
  if (instagram || messenger || tiktok) {
    canales.push({ href: "/settings/channels", label: "Estado" });
  }
  canales.push({ href: "/settings/whatsapp", label: "WhatsApp" });
  if (instagram) canales.push({ href: "/settings/instagram", label: "Instagram" });
  if (messenger) canales.push({ href: "/settings/messenger", label: "Messenger" });
  if (tiktok) canales.push({ href: "/settings/tiktok", label: "TikTok" });

  // #85 — el proveedor de IA se configura aquí; el entorno queda de respaldo.
  const agente: SettingsLink[] = [{ href: "/settings/ai", label: "IA" }];
  if (agenda) agente.push({ href: "/settings/calendar", label: "Agenda" });

  // Módulo de la agencia: todo lo de vender, junto, en «Ventas».
  const ventas: SettingsLink[] = [];
  if (cotizaciones) ventas.push({ href: "/settings/cotizaciones", label: "Cotizaciones" });
  if (cotizaciones) ventas.push({ href: "/settings/vendedor", label: "Vendedor" });
  if (cotizaciones) ventas.push({ href: "/settings/fletes", label: "Fletes" });
  if (pedidos) ventas.push({ href: "/settings/pedidos", label: "Pedidos" });
  if (seguimiento) ventas.push({ href: "/settings/seguimiento", label: "Seguimiento" });
  if (biblioteca) ventas.push({ href: "/settings/biblioteca", label: "Biblioteca" });
  // El reporte semanal al dueño va con COTIZACIONES.
  if (cotizaciones) ventas.push({ href: "/settings/reporte", label: "Reporte semanal" });

  const negocio: SettingsLink[] = [
    { href: "/settings/branding", label: "Marca" },
    // 062 — Tema, letra, tamaño y densidad (cada quien la suya).
    { href: "/settings/appearance", label: "Apariencia" },
    { href: "/settings/templates", label: "Plantillas" },
    // 049 — lo que el equipo inserta con «/atajo» en la Bandeja.
    { href: "/settings/quick-replies", label: "Respuestas rápidas" },
    { href: "/settings/team", label: "Equipo" },
  ];
  if (atribucion) negocio.push({ href: "/settings/ads", label: "Anuncios" });
  // 069 — llaves de la API, el MCP y las apps conectadas (claude.ai, ChatGPT…).
  if (api) negocio.push({ href: "/settings/api", label: "API y MCP" });

  // Con módulos de venta, lo de todos los días va primero y los canales (que
  // se tocan una vez, al instalar) al final.
  const secciones: SettingsSection[] =
    ventas.length > 0
      ? [
          { title: "Ventas", links: ventas },
          { title: "Agente", links: agente },
          { title: "Negocio", links: negocio },
          { title: "Canales", links: canales },
        ]
      : [
          { title: "Canales", links: canales },
          { title: "Agente", links: agente },
          { title: "Negocio", links: negocio },
        ];
  if (cuenta) {
    secciones.push({ title: "Tu cuenta", links: [{ href: "/settings/cuenta", label: "Contraseña" }] });
  }
  return secciones;
}

/** Módulo de la agencia: a dónde lleva «Ajustes» (la primera pantalla de la primera sección). */
export function settingsInicio(secciones: readonly SettingsSection[]): string {
  return secciones[0]?.links[0]?.href ?? "/settings/whatsapp";
}

/** Activa si la ruta es la entrada o cuelga de ella (`/inbox/cv_123`). */
export function isNavActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
