"use client";

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { ImageIcon, Pencil, Trash2, Upload } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  ACEPTA,
  GIROS_SUGERIDOS,
  GIRO_GENERAL,
  MAX_GIRO,
  MAX_TITULO,
  detectarMime,
  pesoLegible,
  problemaDelArchivo,
  type EjemploDto,
} from "@/lib/biblioteca";
import { useCargar } from "@/components/use-cargar";

/**
 * Módulo de la agencia (Treviño AI) — Ajustes → Biblioteca: los ejemplos que
 * el agente manda por WhatsApp, uno por tipo de negocio. El agente dice el
 * giro del cliente y el CRM elige el archivo.
 */

type Datos = { archivos: EjemploDto[]; puedeEditar: boolean; maxArchivos: number };
type Aviso = { ok: boolean; texto: string } | null;

const LISTA_GIROS = "bib-giros";

async function mensajeDeError(res: Response | null, respaldo: string): Promise<string> {
  const j = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
  return j?.error?.message ?? respaldo;
}

export function BibliotecaClient() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);

  const cargar = useCallback(async () => {
    const res = await fetch("/api/settings/biblioteca").catch(() => null);
    if (!res?.ok) return setAviso({ ok: false, texto: "No se pudo cargar la biblioteca" });
    setDatos((await res.json()) as Datos);
  }, []);

  useCargar(cargar);

  if (!datos) return aviso ? <p className="text-sm text-danger-text">{aviso.texto}</p> : null;

  const giros = [...new Set([...GIROS_SUGERIDOS, ...datos.archivos.map((a) => a.giro)])];

  return (
    <div className="max-w-4xl space-y-6">
      <div>
        <h3 className="text-lg font-semibold">Biblioteca</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Imágenes y videos de ejemplo que el agente manda por WhatsApp. El CRM elige el del{" "}
          <strong>tipo de negocio</strong> del cliente; si no hay, manda el de «{GIRO_GENERAL}».
        </p>
        <p className="mt-2 text-xs text-muted-foreground">
          Para que los mande, enciende «Mandar ejemplos» en{" "}
          <Link href="/agent" className="font-medium text-brand-text underline underline-offset-2">
            Agente
          </Link>
          . Solo salen con la ventana de 24 horas abierta.
        </p>
      </div>

      <datalist id={LISTA_GIROS}>
        {giros.map((g) => (
          <option key={g} value={g} />
        ))}
      </datalist>

      {datos.puedeEditar && (
        <Subir
          lleno={datos.archivos.length >= datos.maxArchivos}
          maxArchivos={datos.maxArchivos}
          onSubido={() => void cargar()}
        />
      )}

      {aviso && (
        <p role="status" className={cn("text-sm", aviso.ok ? "text-success-text" : "text-danger-text")}>
          {aviso.texto}
        </p>
      )}

      {datos.archivos.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Todavía no hay ejemplos. Sube el primero; conviene tener uno de «{GIRO_GENERAL}».
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {datos.archivos.map((a) => (
            <Tarjeta
              key={a.id}
              archivo={a}
              editable={datos.puedeEditar}
              onCambio={() => void cargar()}
              onAviso={setAviso}
            />
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {datos.archivos.length} de {datos.maxArchivos} ejemplos. Se guardan en el servidor del CRM.
      </p>
    </div>
  );
}

function Subir({
  lleno,
  maxArchivos,
  onSubido,
}: {
  lleno: boolean;
  maxArchivos: number;
  onSubido: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [titulo, setTitulo] = useState("");
  const [giro, setGiro] = useState("");
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);

  async function elegir(f: File | undefined) {
    if (input.current) input.current.value = "";
    if (!f) return;
    setListo(false);
    // Se revisa aquí lo mismo que en el servidor, para no esperar la subida.
    const cabeza = new Uint8Array(await f.slice(0, 16).arrayBuffer());
    const problema = problemaDelArchivo(detectarMime(cabeza), f.size);
    setError(problema);
    setFile(problema ? null : f);
  }

  async function subir() {
    if (!file) return;
    setSubiendo(true);
    setError(null);
    const form = new FormData();
    form.set("titulo", titulo.trim());
    form.set("giro", giro.trim());
    form.set("archivo", file);
    const res = await fetch("/api/settings/biblioteca", { method: "POST", body: form }).catch(() => null);
    setSubiendo(false);
    if (!res?.ok) {
      return setError(
        await mensajeDeError(res, "No se pudo subir. Revisa tu conexión e inténtalo otra vez.")
      );
    }
    setFile(null);
    setTitulo("");
    setGiro("");
    setListo(true);
    onSubido();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Subir ejemplo</CardTitle>
        <CardDescription>Imagen JPG o PNG (hasta 5 MB) o video MP4 (hasta 16 MB).</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {lleno ? (
          <p className="text-sm text-warning-text">
            Ya hay {maxArchivos} ejemplos. Borra alguno para subir otro.
          </p>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="bib-giro">Tipo de negocio</Label>
                <Input
                  id="bib-giro"
                  list={LISTA_GIROS}
                  value={giro}
                  maxLength={MAX_GIRO}
                  placeholder="Elige uno o escribe otro"
                  onChange={(e) => setGiro(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="bib-titulo">Título</Label>
                <Input
                  id="bib-titulo"
                  value={titulo}
                  maxLength={MAX_TITULO}
                  placeholder="Cita agendada en una barbería"
                  onChange={(e) => setTitulo(e.target.value)}
                />
              </div>
            </div>
            <input
              ref={input}
              type="file"
              accept={ACEPTA}
              className="sr-only"
              aria-label="Imagen o video"
              tabIndex={-1}
              onChange={(e) => void elegir(e.target.files?.[0])}
            />
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="outline" onClick={() => input.current?.click()}>
                <ImageIcon className="mr-2 h-4 w-4" />
                Elegir imagen o video
              </Button>
              <span className="text-sm text-muted-foreground">
                {file ? `${file.name} · ${pesoLegible(file.size)}` : "Ningún archivo elegido"}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button
                onClick={() => void subir()}
                disabled={subiendo || !file || !titulo.trim() || !giro.trim()}
              >
                <Upload className="mr-2 h-4 w-4" />
                {subiendo ? "Subiendo…" : "Subir"}
              </Button>
              {error && <span className="text-sm text-danger-text">{error}</span>}
              {listo && !error && (
                <span className="text-sm text-success-text">Listo: ya está en la biblioteca.</span>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function Vista({ archivo }: { archivo: EjemploDto }) {
  const url = `/api/settings/biblioteca/${archivo.id}/archivo`;
  if (archivo.formato === "video") {
    return (
      <video
        src={url}
        controls
        preload="metadata"
        className="h-64 w-full rounded-md bg-black object-contain"
      />
    );
  }
  return (
    <a href={url} target="_blank" rel="noopener" aria-label={`Ver «${archivo.titulo}» completa`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={url}
        alt={archivo.titulo}
        className="h-64 w-full rounded-md bg-muted object-contain"
        loading="lazy"
      />
    </a>
  );
}

function Tarjeta({
  archivo,
  editable,
  onCambio,
  onAviso,
}: {
  archivo: EjemploDto;
  editable: boolean;
  onCambio: () => void;
  onAviso: (a: Aviso) => void;
}) {
  const [editando, setEditando] = useState(false);
  const [titulo, setTitulo] = useState(archivo.titulo);
  const [giro, setGiro] = useState(archivo.giro);
  const [ocupado, setOcupado] = useState(false);

  async function pedir(init: RequestInit, respaldo: string): Promise<boolean> {
    setOcupado(true);
    const res = await fetch(`/api/settings/biblioteca/${archivo.id}`, init).catch(() => null);
    setOcupado(false);
    if (!res?.ok) {
      onAviso({ ok: false, texto: await mensajeDeError(res, respaldo) });
      return false;
    }
    onAviso(null);
    onCambio();
    return true;
  }

  function cambiar(cambios: Partial<Pick<EjemploDto, "titulo" | "giro" | "activo">>) {
    return pedir(
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(cambios),
      },
      "No se pudo guardar el cambio"
    );
  }

  async function borrar() {
    if (!window.confirm(`¿Borrar «${archivo.titulo}»? El agente ya no lo podrá mandar.`)) return;
    await pedir({ method: "DELETE" }, "No se pudo borrar el ejemplo");
  }

  return (
    <Card className={cn(!archivo.activo && "opacity-60")}>
      <CardContent className="space-y-3 p-4">
        <Vista archivo={archivo} />
        {editando ? (
          <div className="space-y-2">
            <Input
              list={LISTA_GIROS}
              value={giro}
              maxLength={MAX_GIRO}
              aria-label="Tipo de negocio"
              onChange={(e) => setGiro(e.target.value)}
            />
            <Input
              value={titulo}
              maxLength={MAX_TITULO}
              aria-label="Título"
              onChange={(e) => setTitulo(e.target.value)}
            />
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={ocupado || !titulo.trim() || !giro.trim()}
                onClick={async () => {
                  if (await cambiar({ titulo: titulo.trim(), giro: giro.trim() })) setEditando(false);
                }}
              >
                Guardar
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setTitulo(archivo.titulo);
                  setGiro(archivo.giro);
                  setEditando(false);
                }}
              >
                Cancelar
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-1">
            <p className="font-medium leading-snug">{archivo.titulo}</p>
            <Badge variant="secondary">{archivo.giro}</Badge>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          {archivo.formato === "video" ? "Video" : "Imagen"} · {pesoLegible(archivo.tamano)} ·{" "}
          {archivo.envios === 0
            ? "No se ha mandado"
            : `Mandado ${archivo.envios} ${archivo.envios === 1 ? "vez" : "veces"}`}
        </p>
        {editable && !editando && (
          <div className="flex items-center justify-between gap-2 border-t pt-3">
            <div className="flex items-center gap-2 text-sm">
              <Switch
                checked={archivo.activo}
                onCheckedChange={(v) => void cambiar({ activo: v })}
                label={`El agente puede mandar «${archivo.titulo}»`}
                disabled={ocupado}
              />
              <span>{archivo.activo ? "Activo" : "Apagado"}</span>
            </div>
            <div className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => setEditando(true)} disabled={ocupado}>
                <Pencil className="mr-1 h-3.5 w-3.5" />
                Editar
              </Button>
              <Button size="sm" variant="ghost" onClick={() => void borrar()} disabled={ocupado}>
                <Trash2 className="mr-1 h-3.5 w-3.5" />
                Borrar
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
