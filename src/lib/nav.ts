import {
  CalendarDays,
  ChartColumn,
  FlaskConical,
  Inbox,
  ListChecks,
  Settings,
  Sparkles,
  Users,
  type LucideIcon,
} from "lucide-react";
import { canConfigure, esPowerUser } from "@/lib/auth/roles";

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
  /** Barbería — muestra cuántas citas faltan por marcar (solo Citas). */
  porMarcar?: boolean;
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
  role,
}: {
  /** 015 — "Citas" solo existe si esta instancia encendió la agenda. */
  agenda?: boolean;
  /** #86 — La guía de inicio solo para quien puede configurar. */
  role?: string | null;
}): NavGroup[] {
  // Barbería — solo lo que se usa en una barbería: la Bandeja, las Citas y
  // los Clientes. El Pipeline sigue existiendo (el agente mueve etapas por
  // dentro), pero no va en el menú.
  const trabajo: NavItem[] = [
    { href: "/inbox", label: "Bandeja", icon: Inbox, badge: true },
  ];
  if (agenda) trabajo.push({ href: "/bookings", label: "Citas", icon: CalendarDays, porMarcar: true });
  trabajo.push({ href: "/contacts", label: "Clientes", icon: Users });

  const agente: NavItem[] = [];
  // Un miembro del equipo no puede hacer ninguno de los pasos de la guía.
  if (canConfigure(role)) {
    agente.push({ href: "/onboarding", label: "Guía de inicio", icon: ListChecks });
  }
  // Barbería — el agente lo configura y lo prueba solo el power user.
  const powerUser = esPowerUser(role);
  if (powerUser) {
    agente.push(
      { href: "/agent", label: "Agente", icon: Sparkles },
      { href: "/lab", label: "Laboratorio", icon: FlaskConical }
    );
  }

  return [
    { title: "Trabajo", items: trabajo },
    ...(agente.length > 0 ? [{ title: powerUser ? "Agente" : "Inicio", items: agente }] : []),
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
  role,
}: {
  /**
   * Barbería — quién mira. El power user ve todo; el administrador, lo de su
   * negocio; el equipo, solo lo suyo. Sin rol, lo mínimo.
   */
  role?: string | null;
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
  const powerUser = esPowerUser(role);
  const administra = canConfigure(role);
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

  // Barbería — quién atiende, qué se ofrece, cuándo se abre y cómo llegar.
  const barberia: SettingsLink[] = agenda && administra
    ? [
        { href: "/settings/barberos", label: "Barberos" },
        { href: "/settings/servicios", label: "Servicios" },
        { href: "/settings/calendar", label: "Horario" },
        { href: "/settings/local", label: "Datos del local" },
      ]
    : [];

  const negocio: SettingsLink[] = [
    ...(administra ? [{ href: "/settings/branding", label: "Marca" }] : []),
    // 062 — Tema, letra, tamaño y densidad (cada quien la suya).
    { href: "/settings/appearance", label: "Apariencia" },
    // Barbería — las plantillas de WhatsApp y sus avisos automáticos (2026-12-02).
    ...(administra ? [{ href: "/settings/templates", label: "Plantillas" }] : []),
    // 049 — lo que el equipo inserta con «/atajo» en la Bandeja.
    { href: "/settings/quick-replies", label: "Respuestas rápidas" },
    ...(administra ? [{ href: "/settings/team", label: "Equipo" }] : []),
  ];
  if (atribucion && powerUser) negocio.push({ href: "/settings/ads", label: "Anuncios" });
  // 069 — llaves de la API, el MCP y las apps conectadas (claude.ai, ChatGPT…).
  if (api && powerUser) negocio.push({ href: "/settings/api", label: "API y MCP" });

  return [
    ...(barberia.length > 0 ? [{ title: "Barbería", links: barberia }] : []),
    // Barbería — la conexión de WhatsApp y la IA son solo del power user.
    ...(powerUser
      ? [
          { title: "Canales", links: canales },
          { title: "Agente", links: agente },
        ]
      : []),
    { title: "Negocio", links: negocio },
  ];
}

/** Activa si la ruta es la entrada o cuelga de ella (`/inbox/cv_123`). */
export function isNavActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
