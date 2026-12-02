"""Consultar y editar las tareas de GKD (el .xlsx en Google Drive) sin convertirlo a Google Sheets.

    python organizacion/tareas.py listar [--persona Nico] [--abiertas] [--vencidas] [--hasta 2026-12-10] [--punto 3] [--json]
    python organizacion/tareas.py resumen
    python organizacion/tareas.py ver FILA                  una tarea con el contexto de su punto y sus tareas hermanas
    python organizacion/tareas.py contexto [--punto 3]      qué es cada punto, quién lo lleva y cómo se decide
    python organizacion/tareas.py editar FILA [--done | --no-done] [--estado "En curso"] [--fecha "vie 4 dic"]
                                          [--responsable X] [--dupla X] [--nota X | --sumar-nota X] [--tarea X] [--ensayo]
    python organizacion/tareas.py agregar --punto 3 --tarea "..." --responsable Juan --fecha 2026-12-09
                                          [--dupla Nico] [--nota X] [--opinan No] [--ensayo]

FILA es el número de fila de la hoja Tareas (sale en `listar`). Cada edición baja el archivo recién,
lo cambia y lo vuelve a subir al mismo archivo de Drive; Drive guarda la versión anterior.

Credenciales: variable GKD_GOOGLE_CREDENTIALS (el JSON de la cuenta de servicio) o credentials.json en la raíz.
Archivo: variable GKD_TAREAS_FILE_ID o el campo "archivo" de organizacion/recordatorios/personas.json.
"""

import argparse
import copy
import io
import json
import os
import re
import sys
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import openpyxl
import requests
from google.auth.transport.requests import Request
from google.oauth2 import service_account

RAIZ = Path(__file__).resolve().parent.parent
HOJA = "Tareas"
FILA_TITULOS = 4
MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
PERSONAS = ["Adolfo", "Vicente", "Javier", "Juan", "Giorgio", "Ilyan", "Nico"]
ESTADOS = ["Por hacer", "En curso", "Listo"]
MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]
DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"]
PRIMER_AVANCE = date(2026, 11, 26)


def hoy():
    return datetime.now(ZoneInfo("America/Santiago")).date()


# --- Drive ---------------------------------------------------------------------------------------

def credenciales():
    texto = os.environ.get("GKD_GOOGLE_CREDENTIALS")
    if not texto:
        ruta = RAIZ / "credentials.json"
        if not ruta.exists():
            sys.exit("Faltan credenciales: define GKD_GOOGLE_CREDENTIALS o deja credentials.json en la raíz.")
        texto = ruta.read_text()
    cred = service_account.Credentials.from_service_account_info(
        json.loads(texto), scopes=["https://www.googleapis.com/auth/drive"]
    )
    cred.refresh(Request())
    return cred


def id_archivo():
    if os.environ.get("GKD_TAREAS_FILE_ID"):
        return os.environ["GKD_TAREAS_FILE_ID"]
    config = RAIZ / "organizacion" / "recordatorios" / "personas.json"
    if config.exists() and json.loads(config.read_text()).get("archivo"):
        return json.loads(config.read_text())["archivo"]
    sys.exit("Falta el id del archivo: define GKD_TAREAS_FILE_ID.")


def bajar(cred, archivo):
    r = requests.get(
        f"https://www.googleapis.com/drive/v3/files/{archivo}",
        params={"alt": "media", "supportsAllDrives": "true"},
        headers={"Authorization": f"Bearer {cred.token}"},
        timeout=60,
    )
    r.raise_for_status()
    return openpyxl.load_workbook(io.BytesIO(r.content))


def subir(cred, archivo, libro):
    buf = io.BytesIO()
    libro.save(buf)
    r = requests.patch(
        f"https://www.googleapis.com/upload/drive/v3/files/{archivo}",
        params={"uploadType": "media", "supportsAllDrives": "true", "fields": "modifiedTime"},
        headers={"Authorization": f"Bearer {cred.token}", "Content-Type": MIME_XLSX},
        data=buf.getvalue(),
        timeout=120,
    )
    r.raise_for_status()
    return r.json()["modifiedTime"]


# --- Fechas --------------------------------------------------------------------------------------

def parsear_fecha(texto):
    """'Dom 29 nov', 'vie 4 dic', '4 dic' o '2026-12-04' -> date. Otro texto ('Enero', 'Día del asado') -> None."""
    texto = str(texto or "").strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", texto):
        return date.fromisoformat(texto)
    m = re.fullmatch(r"(?:[a-záéí]{3}\s+)?(\d{1,2})\s+([a-záéí]{3})", texto, re.I)
    if not m or m.group(2).lower() not in MESES:
        return None
    mes = MESES.index(m.group(2).lower()) + 1
    # La temporada parte en noviembre de 2026: enero a junio caen en 2027.
    return date(2026 if mes >= 7 else 2027, mes, int(m.group(1)))


def formatear_fecha(d):
    return f"{DIAS[d.weekday()]} {d.day} {MESES[d.month - 1]}"


def dias_de_avance(hasta):
    d = PRIMER_AVANCE
    while d <= hasta:
        yield d
        d += timedelta(days=4 if d.weekday() == 3 else 3)


def avance_para(limite):
    """Último día de avance (lunes o jueves desde el jue 26 nov) antes de la fecha límite."""
    previos = [d for d in dias_de_avance(limite) if d < limite]
    return previos[-1] if previos else None


# --- Lectura -------------------------------------------------------------------------------------

def columnas(hoja):
    return {c.value: c.column for c in hoja[FILA_TITULOS] if c.value}


def ultima_fila(hoja, col):
    fila = FILA_TITULOS
    for r in range(FILA_TITULOS + 1, hoja.max_row + 1):
        if hoja.cell(r, col["Tarea"]).value:
            fila = r
    return fila


def leer(libro):
    hoja = libro[HOJA]
    col = columnas(hoja)
    tareas = []
    for r in range(FILA_TITULOS + 1, ultima_fila(hoja, col) + 1):
        v = {k: hoja.cell(r, c).value for k, c in col.items()}
        if not v.get("Tarea"):
            continue
        limite = parsear_fecha(v.get("Fecha límite"))
        lista = str(v.get("Done") or "").lower().startswith("s") or v.get("Estado") == "Listo"
        tareas.append({
            "fila": r,
            "punto": int(v["Punto"]) if isinstance(v.get("Punto"), float) else v.get("Punto"),
            "tarea": v.get("Tarea"),
            "responsable": v.get("Responsable"),
            "dupla": v.get("Dupla"),
            "opinan": v.get("Los 7 opinan"),
            "avance": v.get("Presentar avance"),
            "fecha_limite": v.get("Fecha límite"),
            "fecha": limite.isoformat() if limite else None,
            "estado": v.get("Estado"),
            "done": v.get("Done") or "",
            "nota": v.get("Nota") or "",
            "lista": lista,
            "vencida": bool(limite and limite < hoy() and not lista),
        })
    return tareas


def de_persona(t, persona):
    persona = persona.capitalize()
    return persona in str(t["responsable"]) or persona in str(t["dupla"]) or t["responsable"] == "Los 7"


def linea(t):
    marca = "LISTA" if t["lista"] else "VENCIDA" if t["vencida"] else t["estado"]
    dupla = f" (con {t['dupla']})" if t["dupla"] not in (None, "", "—") else ""
    return f"[{t['fila']}] P{t['punto']} · {t['fecha_limite']} · {marca} · {t['responsable']}{dupla} · {t['tarea']}"


# --- Escritura -----------------------------------------------------------------------------------

def sincronizar_resumenes(libro, viejo, nuevo):
    """Mantiene la hoja Avances (filas con la misma tarea) y los conteos de Por persona."""
    avisos = []
    if "Avances" in libro.sheetnames and viejo:
        av = libro["Avances"]
        for r in range(1, av.max_row + 1):
            if av.cell(r, 3).value == viejo["tarea"]:
                av.cell(r, 3).value = nuevo["tarea"]
                av.cell(r, 4).value = nuevo["responsable"]
                av.cell(r, 5).value = nuevo["dupla"]
                av.cell(r, 6).value = nuevo["fecha_limite"]
        if viejo["avance"] != nuevo["avance"]:
            avisos.append(
                f"En la hoja Avances la tarea sigue bajo '{viejo['avance']}'; su nuevo día de avance es '{nuevo['avance']}'."
            )
    if nuevo and not viejo:
        avisos.append("La tarea nueva no aparece en la hoja Avances; esa hoja es un resumen.")

    if "Por persona" in libro.sheetnames:
        pp = libro["Por persona"]
        tareas = leer(libro)
        for r in range(5, pp.max_row + 1):
            nombre = pp.cell(r, 2).value
            if nombre not in PERSONAS:
                continue
            suyas = [t for t in tareas if t["responsable"] == nombre]
            pp.cell(r, 4).value = len(suyas)
            avances = sorted(
                (parsear_fecha(t["avance"]), t["avance"]) for t in suyas if parsear_fecha(t["avance"])
            )
            if avances:
                pp.cell(r, 5).value = avances[0][1]
    return avisos


def validar_persona(texto):
    if texto in ("—", "Los 7"):
        return texto
    nombres = [n.strip().capitalize() for n in re.split(r"\s*(?:,|/|\by\b)\s*", texto) if n.strip()]
    malos = [n for n in nombres if n not in PERSONAS]
    if malos:
        sys.exit(f"No conozco a {', '.join(malos)}. Usa: {', '.join(PERSONAS)}, 'Los 7' o '—'.")
    return " y ".join(nombres)


def aplicar_fecha(valores, texto):
    d = parsear_fecha(texto)
    if d:
        valores["Fecha límite"] = formatear_fecha(d)
        av = avance_para(d)
        if av:
            valores["Presentar avance"] = formatear_fecha(av)
    else:
        valores["Fecha límite"] = texto


def editar(args):
    cred, archivo = credenciales(), id_archivo()
    libro = bajar(cred, archivo)
    hoja = libro[HOJA]
    col = columnas(hoja)
    viejo = next((t for t in leer(libro) if t["fila"] == args.fila), None)
    if not viejo:
        sys.exit(f"La fila {args.fila} no es una tarea. Usa `listar` para ver los números.")

    valores = {}
    if args.done:
        valores["Done"], valores["Estado"] = "Sí", "Listo"
    if args.no_done:
        valores["Done"] = None
        if viejo["estado"] == "Listo":
            valores["Estado"] = "En curso"
    if args.estado:
        if args.estado not in ESTADOS:
            sys.exit(f"Estado debe ser uno de: {', '.join(ESTADOS)}")
        valores["Estado"] = args.estado
    if args.fecha:
        aplicar_fecha(valores, args.fecha)
    if args.responsable:
        valores["Responsable"] = validar_persona(args.responsable)
    if args.dupla:
        valores["Dupla"] = validar_persona(args.dupla)
    if args.nota is not None:
        valores["Nota"] = args.nota or None
    if args.sumar_nota:
        valores["Nota"] = " ".join(filter(None, [viejo["nota"], args.sumar_nota]))
    if args.tarea:
        valores["Tarea"] = args.tarea
    if not valores:
        sys.exit("No pediste ningún cambio.")

    for k, v in valores.items():
        print(f"  {k}: {hoja.cell(args.fila, col[k]).value!r} -> {v!r}")
        hoja.cell(args.fila, col[k]).value = v
    nuevo = next(t for t in leer(libro) if t["fila"] == args.fila)
    for aviso in sincronizar_resumenes(libro, viejo, nuevo):
        print("  Ojo:", aviso)

    if args.ensayo:
        print("Ensayo: no subí nada.")
        return
    print(f"Guardado en Drive ({subir(cred, archivo, libro)}).")
    print(linea(nuevo))


def ampliar_rangos(hoja, fila_vieja, fila_nueva):
    """Las validaciones, el formato condicional y el filtro terminan en la última fila; se extienden a la nueva."""
    patron = re.compile(rf"([A-Z]+\$?){fila_vieja}\b")
    for dv in hoja.data_validations.dataValidation:
        dv.sqref = openpyxl.worksheet.cell_range.MultiCellRange(patron.sub(rf"\g<1>{fila_nueva}", str(dv.sqref)))
    formatos = hoja.conditional_formatting
    nuevos = []
    for cf in list(formatos):
        nuevos.append((patron.sub(rf"\g<1>{fila_nueva}", str(cf.sqref)), cf.rules))
    formatos._cf_rules.clear()
    for rango, reglas in nuevos:
        for regla in reglas:
            formatos.add(rango, regla)
    if hoja.auto_filter.ref:
        hoja.auto_filter.ref = patron.sub(rf"\g<1>{fila_nueva}", hoja.auto_filter.ref)


def agregar(args):
    cred, archivo = credenciales(), id_archivo()
    libro = bajar(cred, archivo)
    hoja = libro[HOJA]
    col = columnas(hoja)
    ultima = ultima_fila(hoja, col)
    fila = ultima + 1

    for c in range(1, hoja.max_column + 1):
        origen, destino = hoja.cell(ultima, c), hoja.cell(fila, c)
        if origen.has_style:
            destino._style = copy.copy(origen._style)
    hoja.row_dimensions[fila].height = hoja.row_dimensions[ultima].height
    ampliar_rangos(hoja, ultima, fila)

    valores = {
        "Punto": args.punto,
        "Tarea": args.tarea,
        "Responsable": validar_persona(args.responsable),
        "Dupla": validar_persona(args.dupla) if args.dupla else "—",
        "Los 7 opinan": args.opinan,
        "Estado": "Por hacer",
        "Nota": args.nota,
    }
    aplicar_fecha(valores, args.fecha)
    for k, v in valores.items():
        hoja.cell(fila, col[k]).value = v
    nuevo = next(t for t in leer(libro) if t["fila"] == fila)
    for aviso in sincronizar_resumenes(libro, None, nuevo):
        print("  Ojo:", aviso)

    if args.ensayo:
        print("Ensayo: no subí nada.")
        print(linea(nuevo))
        return
    print(f"Guardado en Drive ({subir(cred, archivo, libro)}).")
    print(linea(nuevo))


def listar(args):
    tareas = leer(bajar(credenciales(), id_archivo()))
    if args.persona:
        tareas = [t for t in tareas if de_persona(t, args.persona)]
    if args.abiertas:
        tareas = [t for t in tareas if not t["lista"]]
    if args.vencidas:
        tareas = [t for t in tareas if t["vencida"]]
    if args.hasta:
        tope = parsear_fecha(args.hasta)
        tareas = [t for t in tareas if t["fecha"] and date.fromisoformat(t["fecha"]) <= tope]
    if args.punto:
        tareas = [t for t in tareas if t["punto"] == args.punto]
    if args.json:
        print(json.dumps(tareas, ensure_ascii=False, indent=2))
        return
    print(f"Hoy {formatear_fecha(hoy())} · {len(tareas)} tareas")
    for t in sorted(tareas, key=lambda t: (t["fecha"] or "9999", t["fila"])):
        print(linea(t))
        if t["nota"]:
            print(f"      nota: {t['nota']}")


def puntos(libro):
    """Lee de 'Como funciona' qué es cada punto y cómo se reparte: {n: {campo: valor}}."""
    hoja = libro["Como funciona"]
    datos, titulos = {}, None
    for fila in hoja.iter_rows(min_row=1, max_row=hoja.max_row):
        valores = [c.value for c in fila[1:6]]
        if valores[0] == "Punto":
            titulos = valores
            continue
        m = re.match(r"(\d+)\.\s*(.+)", str(valores[0] or ""))
        if titulos and m:
            punto = datos.setdefault(int(m.group(1)), {"Nombre": m.group(2)})
            punto.update({t: v for t, v in zip(titulos[1:], valores[1:]) if t and v})
    return datos


def notas_generales(libro):
    hoja = libro["Como funciona"]
    inicio = next((r for r in range(1, hoja.max_row + 1) if hoja.cell(r, 2).value == "Cómo opinan los 7"), None)
    if not inicio:
        return []
    return [hoja.cell(r, 2).value for r in range(inicio + 1, hoja.max_row + 1) if hoja.cell(r, 2).value]


def mostrar_punto(n, info):
    print(f"Punto {n}. {info.get('Nombre')}")
    for campo in ["Fecha clave", "Qué es", "Por confirmar", "Detalles", "Responsable", "Dupla", "Los 7", "Cómo se reparte"]:
        if info.get(campo):
            print(f"  {campo}: {info[campo]}")


def ver(args):
    libro = bajar(credenciales(), id_archivo())
    tareas = leer(libro)
    t = next((t for t in tareas if t["fila"] == args.fila), None)
    if not t:
        sys.exit(f"La fila {args.fila} no es una tarea. Usa `listar` para ver los números.")
    print(linea(t))
    for campo, clave in [("Los 7 opinan", "opinan"), ("Presentar avance", "avance"), ("Estado", "estado"), ("Nota", "nota")]:
        if t[clave]:
            print(f"  {campo}: {t[clave]}")
    print()
    info = puntos(libro).get(t["punto"])
    if info:
        mostrar_punto(t["punto"], info)
    print("\nTareas del mismo punto:")
    for otra in sorted((o for o in tareas if o["punto"] == t["punto"]), key=lambda o: (o["fecha"] or "9999", o["fila"])):
        print(("→ " if otra["fila"] == t["fila"] else "  ") + linea(otra))


def contexto(args):
    libro = bajar(credenciales(), id_archivo())
    for n, info in sorted(puntos(libro).items()):
        if args.punto and n != args.punto:
            continue
        mostrar_punto(n, info)
        print()
    if not args.punto:
        print("Cómo opinan los 7:")
        for nota in notas_generales(libro):
            print(f"  - {nota}")


def resumen(_args):
    tareas = leer(bajar(credenciales(), id_archivo()))
    abiertas = [t for t in tareas if not t["lista"]]
    print(f"Hoy {formatear_fecha(hoy())} · {len(tareas)} tareas · {len(tareas) - len(abiertas)} listas · "
          f"{sum(t['vencida'] for t in tareas)} vencidas")
    for persona in PERSONAS + ["Los 7"]:
        suyas = [t for t in abiertas if t["responsable"] == persona or (persona != "Los 7" and persona in str(t["responsable"]) and t["responsable"] != "Los 7")]
        vencidas = [t for t in suyas if t["vencida"]]
        futuras = sorted((t for t in suyas if t["fecha"] and not t["vencida"]), key=lambda t: t["fecha"])
        proxima = f"{futuras[0]['fecha_limite']}: {futuras[0]['tarea']}" if futuras else "—"
        print(f"{persona}: {len(suyas)} abiertas, {len(vencidas)} vencidas · próxima {proxima}")


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)

    l = sub.add_parser("listar")
    l.add_argument("--persona")
    l.add_argument("--abiertas", action="store_true")
    l.add_argument("--vencidas", action="store_true")
    l.add_argument("--hasta", help="fecha límite máxima, p. ej. 2026-12-10 o 'jue 10 dic'")
    l.add_argument("--punto", type=int)
    l.add_argument("--json", action="store_true")
    l.set_defaults(fn=listar)

    sub.add_parser("resumen").set_defaults(fn=resumen)

    v = sub.add_parser("ver")
    v.add_argument("fila", type=int)
    v.set_defaults(fn=ver)

    c = sub.add_parser("contexto")
    c.add_argument("--punto", type=int)
    c.set_defaults(fn=contexto)

    e = sub.add_parser("editar")
    e.add_argument("fila", type=int)
    e.add_argument("--done", action="store_true")
    e.add_argument("--no-done", action="store_true")
    e.add_argument("--estado")
    e.add_argument("--fecha")
    e.add_argument("--responsable")
    e.add_argument("--dupla")
    e.add_argument("--nota", help="reemplaza la nota; '' la borra")
    e.add_argument("--sumar-nota", help="agrega texto al final de la nota actual")
    e.add_argument("--tarea")
    e.add_argument("--ensayo", action="store_true")
    e.set_defaults(fn=editar)

    a = sub.add_parser("agregar")
    a.add_argument("--punto", type=int, required=True)
    a.add_argument("--tarea", required=True)
    a.add_argument("--responsable", required=True)
    a.add_argument("--fecha", required=True)
    a.add_argument("--dupla")
    a.add_argument("--nota")
    a.add_argument("--opinan", default="No")
    a.add_argument("--ensayo", action="store_true")
    a.set_defaults(fn=agregar)

    args = p.parse_args()
    args.fn(args)


if __name__ == "__main__":
    main()
