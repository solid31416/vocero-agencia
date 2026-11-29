// E2E de la DEMO de barbería. ¡BORRA los clientes, chats y citas de la instancia!
// Solo con la app viva y DEMO=on (y AGENDA=on): pnpm test:e2e:demo
import { request } from "playwright";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const on = (k) => /^(on|1|true|si|sí|yes)$/i.test((process.env[k] ?? "").trim());
if (!on("DEMO") || !on("AGENDA")) {
  console.log("DEMO=on y AGENDA=on son necesarios (y esta prueba borra los datos de la instancia).");
  process.exit(2);
}
let checks = 0;
let failures = 0;
const ok = (name, cond, extra = "") => {
  checks++;
  if (!cond) failures++;
  console.log(`  ${cond ? "OK " : "FAIL"} ${name}${!cond && extra ? ` — ${extra}` : ""}`);
};

const req = await request.newContext({ baseURL: BASE, extraHTTPHeaders: { origin: BASE } });
const j = async (r) => ({ status: r.status(), json: await r.json().catch(() => null) });
const cred = { email: "e2e@vocero.test", password: "password-e2e-123" };
let s = await j(await req.post("/api/auth/sign-up/email", { data: { ...cred, name: "Operador E2E" } }));
if (s.status >= 400) s = await j(await req.post("/api/auth/sign-in/email", { data: cred }));
ok("entra el operador", s.status < 400, `status=${s.status}`);

console.log("== Reinicio ==");
const r1 = await j(await req.post("/api/demo/reiniciar"));
ok("reinicia la demo", r1.status === 200 && r1.json?.ok, JSON.stringify(r1.json));
const f1 = (await j(await req.get("/api/frecuentes?filtro=todos"))).json?.totales;
ok("32 clientes con historia variada", f1?.clientes === 32 && f1.frecuentes > 5 && f1.leToca > 0 && f1.perdidos > 0 && f1.nuevos > 0, JSON.stringify(f1));
const info = (await j(await req.get("/api/reservar"))).json;
if (info) ok("la página de reservas muestra la barbería de ejemplo", info.negocio?.nombre === "Barbería El Clásico" && info.barberos?.length === 3 && info.servicios?.length === 5, JSON.stringify(info.negocio));
const convs = (await j(await req.get("/api/conversations"))).json?.conversations ?? [];
ok("6 chats, con no leídos y uno esperando a una persona", convs.length === 6 && convs.some((c) => c.unreadCount > 0) && convs.some((c) => c.handoffAt), `n=${convs.length}`);
const luis = convs.find((c) => c.contact?.name === "Luis Hernández");
const msgs = luis ? ((await j(await req.get(`/api/conversations/${luis.id}/messages`))).json?.messages ?? []) : [];
ok("el chat donde el agente agenda solo", msgs.some((m) => m.aiGenerated && /Quedó tu Corte/i.test(m.text ?? "")), `n=${msgs.length}`);
const citas = (await j(await req.get(`/api/bookings?from=${new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10)}&to=${new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)}`))).json;
const lista = citas?.bookings ?? [];
ok("hay citas pasadas y por venir", lista.some((b) => b.status === "realizada") && lista.some((b) => b.status === "agendada"), `n=${lista.length}`);
if (on("CAJA")) {
  const caja = (await j(await req.get(`/api/caja?from=${new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)}`))).json;
  ok("la Caja de la semana tiene cobros por barbero", (caja?.resumen?.totalCents ?? 0) > 0 && (caja?.resumen?.barberos ?? caja?.resumen?.filas ?? []).length >= 1, JSON.stringify(caja?.resumen?.porMetodo));
}

console.log("== Lo que mueve un visitante se va al reiniciar ==");
await j(await req.post("/api/barberos", { data: { name: "Barbero Visitante", weeklyHours: null } }));
const r2 = await j(await req.post("/api/demo/reiniciar"));
const barberos = (await j(await req.get("/api/barberos"))).json?.barberos ?? [];
ok("el segundo reinicio deja todo como al principio", r2.status === 200 && !barberos.some((b) => b.name === "Barbero Visitante") && barberos.length === 3, barberos.map((b) => b.name).join(","));
const f2 = (await j(await req.get("/api/frecuentes?filtro=todos"))).json?.totales;
ok("y con los mismos números", JSON.stringify(f2) === JSON.stringify(f1), JSON.stringify(f2));

await req.dispose();
console.log(`\n${checks - failures}/${checks} comprobaciones OK`);
process.exit(failures ? 1 : 0);
