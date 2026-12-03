/**
 * Hook de arranque de Next. El trabajo real vive en instrumentation-node.ts
 * (import dinámico condicionado al runtime para que el bundler edge no
 * intente resolver dependencias de Node como `postgres`).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const {
      checkMediaDir,
      cleanupOrphanRuns,
      encryptLegacySecrets,
      resumeDispatch,
      resumeWebhooks,
    } = await import("./instrumentation-node");
    await checkMediaDir();
    await cleanupOrphanRuns();
    await encryptLegacySecrets();
    resumeDispatch();
    resumeWebhooks();
    // Módulo de la agencia: contador de mensajes y costo de Meta (CONTADOR_MENSAJES).
    const { iniciarContador } = await import("./server/contador-mensajes/worker");
    iniciarContador();
    // Módulo de la agencia: recordatorios de cita (RECORDATORIOS_CITAS).
    const { iniciarRecordatorios } = await import("./server/recordatorios/worker");
    iniciarRecordatorios();
    // Barbería: «Vuelve por tu corte» (VUELVE_POR_TU_CORTE).
    const { iniciarVuelve } = await import("./server/vuelve/worker");
    iniciarVuelve();
    // Barbería: «Califícanos», reseñas en Google (va con RECORDATORIOS_CITAS).
    const { iniciarResenas } = await import("./server/resenas/worker");
    iniciarResenas();
    // Barbería: la IA vuelve sola a los minutos de «Cuándo vuelve la IA», con reloj.
    const { iniciarRelojIaVuelve } = await import("./server/inbox/ia-vuelve-reloj");
    iniciarRelojIaVuelve();
    // Barbería: lo que nadie marcó se marca solo «Asistió» al terminar el día.
    const { iniciarMarcarSola } = await import("./server/por-marcar/marcar-sola");
    iniciarMarcarSola();
  }
}
