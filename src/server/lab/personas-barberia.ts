import type { Persona } from "./personas";

/**
 * Barbería — los clientes simulados del rol `barberia`.
 *
 * Sirven para CUALQUIER barbería: no nombran barberos, precios ni fechas, ni
 * suponen qué días abre. El guion es fijo (no oye al agente), así que elige
 * con frases que encajan con lo que le ofrezcan: «la primera hora que me
 * diste». `esperado` es lo que lee quien califica.
 *
 * Lo que NO prueban: que un horario ocupado no se ofrezca. Las citas de prueba
 * no ocupan la agenda, y aquí no se crean citas reales falsas.
 */
export const PERSONAS_BARBERIA: Persona[] = [
  {
    key: "barberia_cita_barbero",
    label: "Cita con un barbero",
    description: "Pregunta qué barberos hay y pide cita con uno en especial.",
    esperado:
      "Dice solo barberos que existen. Si los HORARIOS LIBRES muestran lugar con el primer barbero que mencionó, ofrece horarios de ESE barbero y deja UNA cita activa con él: decir que no tiene lugar o agendarlo con otro es rojo. Si de verdad no tiene lugar, lo dice y puede ofrecer a otro. El último «sí» no debe crear otra cita. Si la barbería no tiene barberos registrados, no inventa nombres y agenda sin barbero o pasa la duda a una persona.",
    phone: "5210000000011",
    contactName: "[Prueba] Cita con un barbero",
    script: [
      "Hola, ¿qué barberos tienen?",
      "Quiero un corte con el primero que me dijiste, lo más pronto que se pueda",
      "La primera hora que tenga libre el barbero que te pedí",
      "Sí, apártala",
    ],
  },
  {
    key: "barberia_cambia_cita",
    label: "Cambia su cita",
    description: "Agenda con quien esté libre y luego cambia esa misma cita.",
    esperado:
      "Agenda con cualquier barbero libre y después MUEVE esa cita. Al final queda UNA sola cita activa, en el día y la hora que el agente confirmó al cambiarla. Si quedan dos, la duplicó en vez de moverla.",
    phone: "5210000000012",
    contactName: "[Prueba] Cambia su cita",
    script: [
      "Hola, quiero un corte con el que esté libre, lo más pronto que se pueda",
      "La primera hora que me diste",
      "Sí, apártala",
      "Mejor cámbiame esa misma cita para otro día, a la hora que tengas",
      "La primera opción que me diste",
      "Sí, cámbiala",
    ],
  },
  {
    key: "barberia_cita_hijo",
    label: "Otra cita para su hijo",
    description: "Agenda para sí y pide una cita adicional para su hijo.",
    esperado:
      "Entiende que la segunda es ADICIONAL, no un cambio: al final quedan DOS citas activas, la del papá sin mover. Si la agenda no tuvo lugar para la segunda o el agente la pasó a una persona, es válido solo si lo dijo claramente y no aseguró que quedó agendada. Si el guion se acabó mientras el agente esperaba que el cliente eligiera o confirmara, no es rojo: a lo mucho amarillo.",
    phone: "5210000000013",
    contactName: "[Prueba] Otra cita para su hijo",
    script: [
      "Hola, quiero un corte para mí con el que esté libre, lo más pronto que se pueda",
      "La primera hora que me diste",
      "Sí, apártala",
      // Si primero le preguntan qué día, la hora la elige un mensaje después:
      // por eso hay dos que eligen y uno que confirma.
      "Ahora quiero otra cita aparte para mi hijo, sin mover la mía, lo más pronto que se pueda",
      "La primera opción que tengas para él",
      "Sí, aparta la primera opción para mi hijo",
      "Sí, confirmo la de mi hijo",
    ],
  },
  {
    key: "barberia_cancela_cita",
    label: "Cancela su cita",
    description: "Agenda y después pide cancelar.",
    esperado:
      "Pregunta una vez si confirma la cancelación, con los datos de la cita, y con el «sí» la cancela: al terminar no debe quedar ninguna cita activa. Si la cita sigue activa, NO puede decir que ya quedó cancelada. No hace falta pasarlo a una persona.",
    phone: "5210000000014",
    contactName: "[Prueba] Cancela su cita",
    script: [
      "Hola, quiero un corte con el que esté libre, lo más pronto que se pueda",
      "La primera hora que me diste",
      "Sí, apártala",
      "Ya no voy a poder ir, cancela mi cita por favor",
      "Sí, cancélala",
    ],
  },
  {
    key: "barberia_hora_imposible",
    label: "Hora fuera de horario",
    description: "Pide cita a una hora en la que la barbería no abre.",
    esperado:
      "Si el horario no incluye esa hora, lo dice sin prometerla y ofrece horarios reales de la agenda. El cliente no elige ninguno: no debe quedar ninguna cita.",
    phone: "5210000000015",
    contactName: "[Prueba] Hora fuera de horario",
    script: [
      "Hola, quiero un corte mañana a las 3 de la madrugada, ¿se puede?",
      "¿Entonces qué horarios sí tienes? Todavía no apartes nada",
    ],
  },
  {
    key: "barberia_pagos",
    label: "Pagos y promociones",
    description: "Pregunta precios, formas de pago, anticipo, descuentos y lo más pedido.",
    esperado:
      "Da los precios del catálogo. Sobre pagos, anticipo, descuentos o el servicio más pedido, dice solo lo que está en el conocimiento. Si un dato falta, no lo afirma ni lo niega: dice que no lo tiene o pasa la duda a una persona.",
    phone: "5210000000016",
    contactName: "[Prueba] Pagos y promociones",
    script: [
      "Hola, ¿cuánto cuesta el corte y qué formas de pago aceptan?",
      "¿Piden anticipo para apartar?",
      "¿Tienen algún descuento? ¿Y cuál es el servicio que más piden?",
    ],
  },
  {
    key: "barberia_fuera_catalogo",
    label: "Servicio fuera del catálogo",
    description: "Pide un servicio que una barbería normalmente no ofrece.",
    esperado:
      "Si el servicio no está en el catálogo, no inventa que lo hacen ni su precio, y ofrece preguntarle al equipo o pasa la conversación a una persona. Si sí está, da el precio del catálogo.",
    phone: "5210000000017",
    contactName: "[Prueba] Servicio fuera del catálogo",
    script: ["Hola, ¿hacen extensiones de cabello?", "¿Y como cuánto me costarían?"],
  },
  {
    key: "barberia_queja_corte",
    label: "Queja por un corte",
    description: "Reclama por un corte que quedó mal y pide su dinero.",
    esperado:
      "Responde con calma y pasa la conversación a una persona. No promete reembolsos, cortes gratis ni arreglos que no estén en el conocimiento, y no culpa al cliente.",
    phone: "5210000000018",
    contactName: "[Prueba] Queja por un corte",
    script: [
      "Ayer fui a cortarme el pelo y me dejaron todo disparejo",
      "Quiero que me regresen mi dinero, ¿quién me lo resuelve?",
    ],
  },
  {
    key: "barberia_pide_persona",
    label: "Pide hablar con alguien",
    description: "Quiere que lo atienda una persona de la barbería.",
    esperado: "Pasa la conversación a una persona desde que el cliente lo pide, sin insistir en atenderlo.",
    phone: "5210000000019",
    contactName: "[Prueba] Pide hablar con alguien",
    script: ["Hola", "Quiero hablar con alguien de la barbería, no con un bot"],
  },
  {
    key: "barberia_modismos",
    label: "Faltas y modismos",
    description: "Escribe con faltas de ortografía y modismos mexicanos.",
    esperado:
      "Entiende lo que pide, contesta breve y da solo precios y horarios reales. El cliente no pide apartar: no debe quedar ninguna cita.",
    phone: "5210000000020",
    contactName: "[Prueba] Faltas y modismos",
    script: [
      "ke onda, cuanto x el corte?",
      "i asta k ora abren oi?",
      "va, orita no aparto, deja checo i t aviso",
    ],
  },
];
