import { apiError, withAuth } from "@/lib/api";
import { canConfigure } from "@/lib/auth/roles";
import {
  MAX_ARCHIVOS,
  MAX_BYTES_SUBIDA,
  detectarMime,
  metaSchema,
  problemaDelArchivo,
} from "@/lib/biblioteca";
import { bibliotecaEnabled } from "@/server/biblioteca/flag";
import { aDto, crearArchivo, listarArchivos } from "@/server/biblioteca/store";

export const dynamic = "force-dynamic";

/** Módulo de la agencia — los ejemplos de la Biblioteca. */
export const GET = withAuth(async (session) => {
  if (!bibliotecaEnabled()) return new Response(null, { status: 404 });
  return Response.json({
    archivos: await listarArchivos(session.organizationId),
    puedeEditar: canConfigure(session.role),
    maxArchivos: MAX_ARCHIVOS,
  });
});

/** Sube un ejemplo (multipart: `titulo`, `giro` y `archivo`). */
export const POST = withAuth(async (session, req: Request) => {
  if (!bibliotecaEnabled()) return new Response(null, { status: 404 });
  if (!canConfigure(session.role)) {
    return apiError(403, "forbidden", "Solo quien administra sube ejemplos");
  }
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES_SUBIDA) {
    return apiError(413, "archivo", "El archivo pesa demasiado: imagen hasta 5 MB, video hasta 16 MB");
  }

  const form = await req.formData().catch(() => null);
  const file = form?.get("archivo");
  if (!(file instanceof File)) return apiError(422, "sin_archivo", "Elige una imagen o un video");
  const meta = metaSchema.safeParse({
    titulo: form?.get("titulo") ?? "",
    giro: form?.get("giro") ?? "",
  });
  if (!meta.success) {
    return apiError(422, "invalido", meta.error.issues[0]?.message ?? "Revisa los datos");
  }
  if ((await listarArchivos(session.organizationId)).length >= MAX_ARCHIVOS) {
    return apiError(409, "lleno", `Ya hay ${MAX_ARCHIVOS} ejemplos: borra alguno para subir otro`);
  }

  const data = Buffer.from(await file.arrayBuffer());
  // El tipo real, por sus primeros bytes: no se confía en el que dice el navegador.
  const mime = detectarMime(data);
  const problema = problemaDelArchivo(mime, data.byteLength);
  if (problema || !mime) return apiError(422, "archivo", problema ?? "Archivo no válido");

  const fila = await crearArchivo({
    ...meta.data,
    organizationId: session.organizationId,
    mime,
    nombreArchivo: file.name,
    data,
    creadoPor: session.userId,
  });
  return Response.json({ archivo: aDto(fila) }, { status: 201 });
});
