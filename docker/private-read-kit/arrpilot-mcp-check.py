#!/usr/bin/env python3
"""Read one catalogue, Sonarr episode or agenda page through the local ArrPilot MCP trial."""
import argparse
from base64 import urlsafe_b64encode
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import re
from secrets import compare_digest, token_urlsafe
import sys
from time import monotonic
from urllib.parse import parse_qs, urlencode, urlsplit

CLIENT = "arrpilot-local-test"
CALLBACK_PATH = "/client-callback"
VERSION = "2025-11-25"
TOOL = "read_local_arr_catalogue_page"
EPISODE_TOOL = "list_local_sonarr_episodes"
EPISODE_MAX_ROWS = 1500
AGENDA_TOOL = "read_local_arr_agenda"
SOURCE_PATTERN = r"arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
AGENDA_MAX_ROWS = 512 + 512 * 3
AGENDA_MAX_PAGE = (AGENDA_MAX_ROWS + 19) // 20
MAX_BODY = 128 * 1024
WORK_TOOL = "read_local_arr_work_catalogue"
# The structured result and textual MCP representation can both contain
# 1,024 bounded copies, including escaped characters in 160-character titles.
WORK_MAX_BODY = 3 * 1024 * 1024


class Refused(Exception):
    pass


class SourceNotVisible(Refused):
    """The tool masked the result; this does not establish why."""


def loopback_port(value, suffix):
    match = re.fullmatch(r"http://127[.]0[.]0[.]1:([1-9][0-9]{0,4})" + suffix, value)
    if not match or int(match[1]) > 65535:
        raise Refused("Utilise l’adresse IPv4 locale exacte affichée par le kit.")
    return int(match[1])


class Callback(HTTPServer):
    code = None
    denied = False

    def get_request(self):
        sock, addr = super().get_request()
        sock.settimeout(max(0.01, min(2, self.deadline - monotonic())))
        return sock, addr

    def handle_error(self, request, client_address):
        # Do not place OAuth parameters or browser requests in terminal logs.
        pass


class BrowserReturn(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, status, message):
        content = message.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        server = self.server
        if (
            self.headers.get_all("Host") != [f"127.0.0.1:{server.server_port}"]
            or not self.path.startswith(CALLBACK_PATH + "?")
            or len(self.path) > 4096
            or monotonic() >= server.deadline
        ):
            return self.reply(400, "Retour OAuth non reconnu.")
        try:
            values = parse_qs(urlsplit(self.path).query, strict_parsing=True,
                              keep_blank_values=True, max_num_fields=8)
        except ValueError:
            return self.reply(400, "Retour OAuth non reconnu.")
        state = values.get("state", [])
        if (
            len(state) != 1
            or not state[0].isascii()
            or not compare_digest(state[0], server.state)
            or ("iss" in values and values["iss"] != [server.issuer])
        ):
            return self.reply(400, "Retour OAuth non reconnu.")
        if "error" in values and "code" not in values:
            server.denied = True
            return self.reply(200, "Autorisation non accordée. Ferme cette page.")
        codes = values.get("code", [])
        if len(codes) != 1 or not re.fullmatch(r"[A-Za-z0-9._~-]{1,2048}", codes[0]):
            return self.reply(400, "Retour OAuth non reconnu.")
        server.code = codes[0]
        return self.reply(200, "Retour reçu. Consulte le résultat dans le terminal.")


def authorize(issuer, resource, callback_port, verifier, *, timeout=180, output=print):
    state = token_urlsafe(24)
    redirect = f"http://127.0.0.1:{callback_port}{CALLBACK_PATH}"
    challenge = urlsafe_b64encode(sha256(verifier.encode("ascii")).digest()).rstrip(b"=").decode("ascii")
    parameters = urlencode({
        "response_type": "code", "client_id": CLIENT, "redirect_uri": redirect,
        "scope": "library:read", "resource": resource, "state": state,
        "code_challenge_method": "S256", "code_challenge": challenge,
    })
    with Callback(("127.0.0.1", callback_port), BrowserReturn) as server:
        server.state, server.issuer, server.deadline = state, issuer, monotonic() + timeout
        output("Ouvre ce lien dans ton navigateur, puis autorise la source choisie :", file=sys.stderr)
        output(f"{issuer}/auth?{parameters}", file=sys.stderr, flush=True)
        while not server.code and not server.denied and monotonic() < server.deadline:
            server.timeout = max(0, server.deadline - monotonic())
            server.handle_request()
        if server.denied:
            raise Refused("L’autorisation n’a pas été accordée.")
        if not server.code:
            raise Refused("Aucun retour du navigateur dans le délai. Relance le client.")
        return server.code, redirect


def post(port, path, body, headers, *, expected=200, max_body=MAX_BODY):
    # Literal IP, no ambient proxy, no redirect, no cookie jar.
    connection = HTTPConnection("127.0.0.1", port, timeout=9)
    try:
        connection.request("POST", path, body, headers)
        response = connection.getresponse()
        if response.status != expected:
            raise Refused(f"Le serveur local a refusé la demande (HTTP {response.status}).")
        data = response.read(max_body + 1)
        if len(data) > max_body:
            raise Refused("La réponse du serveur local dépasse la limite.")
        return response.headers.get_content_type(), data
    finally:
        connection.close()


def exchange(port, resource, code, redirect, verifier):
    content_type, payload = post(port, "/token", urlencode({
        "grant_type": "authorization_code", "client_id": CLIENT,
        "code": code, "redirect_uri": redirect, "code_verifier": verifier,
        "resource": resource,
    }), {"Content-Type": "application/x-www-form-urlencoded"})
    if content_type != "application/json":
        raise Refused("Réponse OAuth non reconnue.")
    result = json.loads(payload)
    token = result.get("access_token") if isinstance(result, dict) else None
    if (
        not isinstance(token, str)
        or not re.fullmatch(r"[A-Za-z0-9._~+/-]{1,4096}=*", token)
        or str(result.get("token_type", "")).lower() != "bearer"
        or "refresh_token" in result
    ):
        raise Refused("Réponse OAuth non reconnue.")
    return token


def rpc(port, token, method, params, *, message_id=None):
    request = {"jsonrpc": "2.0", "method": method, "params": params}
    if message_id is not None:
        request["id"] = message_id
    body_limit = {"max_body": WORK_MAX_BODY} if method == "tools/call" and params.get("name") == WORK_TOOL else {}
    content_type, data = post(port, "/mcp", json.dumps(request), {
        "Content-Type": "application/json", "Accept": "application/json, text/event-stream",
        "Authorization": "Bearer " + token, "MCP-Protocol-Version": VERSION,
    }, expected=202 if message_id is None else 200, **body_limit)
    if message_id is None:
        return None
    if content_type == "text/event-stream":
        frames = data.replace(b"\r\n", b"\n").split(b"\n\n")
        objects = (b"\n".join(line[5:].lstrip(b" ") for line in frame.split(b"\n")
                            if line.startswith(b"data:")) for frame in frames)
        replies = [json.loads(payload) for payload in objects if payload]
    elif content_type == "application/json":
        replies = [json.loads(data)]
    else:
        raise Refused("Réponse MCP non reconnue.")
    matches = [r for r in replies if isinstance(r, dict) and r.get("id") == message_id]
    if len(matches) != 1 or matches[0].get("jsonrpc") != "2.0":
        raise Refused("Réponse MCP non reconnue.")
    result = matches[0].get("result")
    if (method == "tools/call" and params.get("name") == TOOL
            and isinstance(result, dict) and set(result) == {"isError", "content"}
            and result["isError"] is True
            and result["content"] == [{"type": "text", "text": "Source not visible."}]):
        raise SourceNotVisible("Le catalogue n’est pas accessible à cette autorisation.")
    if not isinstance(result, dict) or result.get("isError"):
        raise Refused("Le catalogue n’est pas accessible à cette autorisation.")
    return result


def initialize(port, token):
    initial = rpc(port, token, "initialize", {
        "protocolVersion": VERSION, "capabilities": {},
        "clientInfo": {"name": CLIENT, "version": "1.0.0"},
    }, message_id=1)
    if initial.get("protocolVersion") != VERSION:
        raise Refused("Version MCP non reconnue pour ce kit.")
    rpc(port, token, "notifications/initialized", {})


RELEASE_KINDS = {"cinema": "theatricalOn", "digital": "digitalOn", "physical": "physicalOn"}


def read_page(port, token, source, page, title=None, expected_kind=None,
              release_dates=False, release_window=None, filters=None, file_counts=False,
              extended_radarr=False, include_resolution=False):
    initialize(port, token)
    arguments = {"source": source, "page": page}
    if extended_radarr:
        arguments["extendedRadarr"] = True
    if include_resolution:
        arguments["includeResolution"] = True
    if filters:
        arguments.update(filters)
    if file_counts:
        arguments["includeFileCounts"] = True
    if title is not None:
        arguments["title"] = title
    if release_dates:
        arguments["includeReleaseDates"] = True
    if release_window is not None:
        arguments["releaseWindow"] = release_window
        arguments["includeReleaseCoverage"] = True
    result = rpc(port, token, "tools/call", {
        "name": TOOL, "arguments": arguments,
    }, message_id=2).get("structuredContent")
    if isinstance(result, dict) and result.get("state") == "unavailable":
        if result.get("reason") == "catalogue-too-large":
            raise Refused("Catalogue trop volumineux : limite de 512 titres et 1 Mio par source.")
        raise Refused("Source indisponible. Vérifie son accès dans ArrPilot.")
    if not isinstance(result, dict) or result.get("state") != "observed":
        raise Refused("Réponse du catalogue non reconnue.")
    return validated_catalogue_page(result, page, expected_kind, release_dates,
                                    release_window, filters, file_counts, extended_radarr,
                                    include_resolution)


def validated_catalogue_page(result, page, expected_kind, release_dates=False,
                             release_window=None, filters=None, file_counts=False,
                             extended_radarr=False, include_resolution=False):
    if extended_radarr:
        if result.get("kind") != "radarr":
            raise Refused("Type de source inattendu : Radarr attendu.")
        expected_kind = "radarr"
    limit = 10000 if extended_radarr else 512
    resolution_filter = (filters or {}).get("resolution")
    show_resolution = include_resolution or resolution_filter is not None
    if expected_kind is not None and result.get("kind") != expected_kind:
        raise Refused("Type de source inattendu : vérifie que tu as sélectionné le bon brouillon.")
    rows = result.get("rows")
    if (not isinstance(rows, list) or len(rows) > 20 or result.get("page") != page
            or ((release_dates or filters or file_counts or extended_radarr) and type(result.get("page")) is not int)):
        raise Refused("Page du catalogue non reconnue.")
    safe_rows = []
    for row in rows:
        if (not isinstance(row, dict) or not isinstance(row.get("title"), str)
                or type(row.get("year")) is not int or type(row.get("monitored")) is not bool
                or row.get("files") not in ("reported", "none", "unknown")):
            raise Refused("Page du catalogue non reconnue.")
        if filters and (("year" in filters and row["year"] != filters["year"])
                        or ("monitoring" in filters
                            and row["monitored"] != (filters["monitoring"] == "monitored"))
                        or ("fileState" in filters and row["files"] != filters["fileState"])):
            raise Refused("Résultat hors des filtres du catalogue demandés.")
        answer = {k: row[k] for k in ("title", "year", "monitored", "files")}
        if show_resolution:
            resolution = row.get("reportedResolution")
            if ("reportedResolution" in row
                    and (type(resolution) is not int or resolution not in (480, 576, 720, 1080, 2160)
                         or row["files"] != "reported")):
                raise Refused("Résolution Radarr non reconnue.")
            if resolution_filter is not None and (row["files"] != "reported" or
                    (resolution is not None if resolution_filter == "unknown" else resolution != resolution_filter)):
                raise Refused("Résultat hors du filtre de résolution demandé.")
            if resolution is not None:
                answer["reportedResolution"] = resolution
        if release_dates and "releaseDates" in row:
            dates = row["releaseDates"]
            if not isinstance(dates, dict) or not dates or set(dates) - set(RELEASE_KINDS.values()):
                raise Refused("Dates de sortie Radarr non reconnues.")
            try:
                for kind, day in dates.items():
                    iso_day(day)
                    if release_window and (not release_window["from"] <= day <= release_window["to"]
                                           or release_window.get("kind", kind) != kind):
                        raise ValueError("outside requested window")
            except (TypeError, ValueError):
                raise Refused("Dates de sortie Radarr non reconnues.") from None
            answer["releaseDates"] = dates
        elif release_window:
            raise Refused("Résultat sans date dans la période demandée.")
        safe_rows.append(answer)
    next_page = result.get("nextPage")
    if next_page is not None and (type(next_page) is not int or next_page != page + 1):
        raise Refused("Page du catalogue non reconnue.")
    answer = {"page": page, "nextPage": next_page, "rows": safe_rows}
    if release_dates or filters or file_counts or extended_radarr:
        total = result.get("totalMatches")
        if (type(total) is not int or not 0 <= total <= limit
                or len(rows) != min(20, max(0, total - (page - 1) * 20))
                or next_page != (page + 1 if page * 20 < total else None)):
            raise Refused("Pagination du catalogue filtré non reconnue.")
        answer["totalMatches"] = total
        if file_counts:
            counts = result.get("fileCounts")
            states = ("reported", "none", "unknown")
            only = "reported" if resolution_filter is not None else (filters or {}).get("fileState")
            if (not isinstance(counts, dict) or set(counts) != set(states)
                    or any(type(counts[state]) is not int
                           or not sum(row["files"] == state for row in rows) <= counts[state] <= total
                           or (only is not None and state != only and counts[state] != 0)
                           for state in states)
                    or sum(counts.values()) != total):
                raise Refused("Bilan des fichiers du catalogue non reconnu.")
            answer["fileCounts"] = {state: counts[state] for state in states}
        if release_window is not None:
            coverage = result.get("releaseCoverage")
            fields = ("considered", "outside", "missing")
            if (not isinstance(coverage, dict) or set(coverage) != set(fields)
                    or any(type(coverage[key]) is not int or not 0 <= coverage[key] <= limit
                           for key in fields)
                    or coverage["considered"] != total + coverage["outside"] + coverage["missing"]):
                raise Refused("Bilan de couverture des sorties Radarr non reconnu.")
            answer["releaseCoverage"] = {key: coverage[key] for key in fields}
    return answer


def read_mixed_catalogue(port, token, sonarr, radarr, series_page, films_page,
                         title=None, filters=None, summary=False):
    initialize(port, token)
    result = rpc(port, token, "tools/call", {
        "name": "read_local_arr_mixed_catalogue",
        "arguments": {
            "sonarrSource": sonarr, "radarrSource": radarr,
            "seriesPage": series_page, "filmsPage": films_page,
            **({"title": title} if title is not None else {}), **(filters or {}),
        },
    }, message_id=2).get("structuredContent")
    invalid = Refused("Réponse de la recherche commune non reconnue.")
    if not isinstance(result, dict) or set(result) != {"state", "series", "films"}:
        raise invalid
    groups = {}
    observed = 0
    for name, kind, page in (("series", "sonarr", series_page), ("films", "radarr", films_page)):
        group = result[name]
        if not isinstance(group, dict):
            raise invalid
        if group.get("state") == "unavailable":
            if set(group) - {"state", "reason"} or (
                    "reason" in group and group["reason"] != "catalogue-too-large"):
                raise invalid
            groups[name] = dict(group)
            continue
        if (group.get("state") != "observed"
                or set(group) != {"state", "kind", "page", "rows", "nextPage", "totalMatches", "fileCounts"}
                or not isinstance(group["rows"], list)
                or any(not isinstance(row, dict) or set(row) != {"title", "year", "monitored", "files"}
                       for row in group["rows"])):
            raise invalid
        safe = validated_catalogue_page(group, page, kind, filters=filters, file_counts=True)
        if summary:
            safe.pop("rows")
        groups[name] = {"state": "observed", "kind": kind, **safe}
        observed += 1
    state = ("unavailable", "partial", "observed")[observed]
    if result["state"] != state:
        raise invalid
    return {"state": state, **groups}


def read_work_catalogue(port, token, first, second, page, title=None, filters=None, summary=False, include_resolution=False, *, compare_files=False):
    include_resolution = include_resolution or compare_files
    initialize(port, token)
    result = rpc(port, token, "tools/call", {
        "name": WORK_TOOL,
        "arguments": {
            "firstSource": first, "secondSource": second, "page": page,
            **({"title": title} if title is not None else {}), **(filters or {}),
            **({"includeResolution": True} if include_resolution else {}),
            **({"includeFileSize": True, "includeObservedAt": True} if compare_files else {}),
        },
    }, message_id=2).get("structuredContent")
    invalid = Refused("Réponse de la médiathèque unifiée non reconnue.")
    fields = {"state", "sources", "page", "totalGroups", "totalCopies", "nextPage", "rows"}
    if compare_files:
        fields.add("observedAt")
    if (filters or {}).get("includeSourceLimits") is True:
        fields.add("sourceLimits")
    if ((filters or {}).get("includeWorkCounts") is True
            and isinstance(result, dict) and result.get("state") in ("partial", "observed")):
        fields.add("workCounts")
    if not isinstance(result, dict) or set(result) != fields:
        raise invalid
    sources = result["sources"]
    groups, copies = result["totalGroups"], result["totalCopies"]
    rows = result["rows"]
    if (not isinstance(sources, list) or len(sources) != 2
            or any(slot not in ("observed", "unavailable") for slot in sources)
            or result["state"] != ("unavailable", "partial", "observed")[sources.count("observed")]
            or type(groups) is not int or type(copies) is not int
            or not 0 <= groups <= copies <= 512 * sources.count("observed")
            or (groups == 0) != (copies == 0)
            or type(result["page"]) is not int or result["page"] != page
            or result["nextPage"] != (page + 1 if page * 20 < groups else None)
            or type(result["nextPage"]) not in (int, type(None))
            or not isinstance(rows, list) or len(rows) != max(0, min(20, groups - (page - 1) * 20))):
        raise invalid
    if "sourceLimits" in fields:
        limits = result["sourceLimits"]
        if (not isinstance(limits, list) or len(limits) != 2 or any(
                code is not None and (code != "catalogue-too-large" or state != "unavailable")
                for code, state in zip(limits, sources))):
            raise invalid
    counts = result.get("workCounts")
    count_fields = ("fileReported", "allMatchingCopiesReportNoFile", "insufficientEvidence")
    if "workCounts" in fields and (not isinstance(counts, dict) or set(counts) != set(count_fields)
            or any(type(counts[key]) is not int or not 0 <= counts[key] <= groups for key in count_fields)
            or sum(counts.values()) != groups):
        raise invalid
    copy_filter = (filters or {}).get("copies")
    min_per_group = 2 if copy_filter else 1
    if copies < min_per_group * groups or (
            groups and copy_filter == "multiple-sources" and sources != ["observed", "observed"]):
        raise invalid
    if compare_files:
        observed_at = result["observedAt"]
        if not isinstance(observed_at, list) or len(observed_at) != 2:
            raise invalid
        for state, instant in zip(sources, observed_at):
            if state == "unavailable":
                if instant is not None:
                    raise invalid
                continue
            if (not isinstance(instant, str)
                    or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z", instant)):
                raise invalid
            try:
                datetime.fromisoformat(instant[:-1] + "+00:00")
            except ValueError:
                raise invalid from None
    visible_copies = 0
    identities = set()
    for work in rows:
        if not isinstance(work, dict) or set(work) != {"kind", "identity", "copies"}:
            raise invalid
        kind, identity, entries = work["kind"], work["identity"], work["copies"]
        if kind not in ("sonarr", "radarr") or not isinstance(entries, list) or not entries:
            raise invalid
        if identity is None:
            if len(entries) != 1:
                raise invalid
        else:
            if (not isinstance(identity, dict) or set(identity) != {"service", "id"}
                    or identity["service"] != ("tvdb" if kind == "sonarr" else "tmdb")
                    or type(identity["id"]) is not int or not 1 <= identity["id"] <= 2147483647):
                raise invalid
            unique = (kind, identity["id"])
            if unique in identities:
                raise invalid
            identities.add(unique)
        for copy in entries:
            required = {"sourceSlot", "title", "year", "files", "monitored"}
            if isinstance(copy, dict) and include_resolution and kind == "radarr" and copy.get("files") == "reported":
                required.add("reportedResolution")
                value = copy.get("reportedResolution")
                if value is not None and (type(value) is not int or value not in (480, 576, 720, 1080, 2160)):
                    raise invalid
            if isinstance(copy, dict) and compare_files and kind == "radarr" and copy.get("files") == "reported":
                required.add("reportedFileBytes")
                size = copy.get("reportedFileBytes")
                if size is not None and (type(size) is not int or not 1 <= size <= 9007199254740991):
                    raise invalid
            if (not isinstance(copy, dict)
                    or set(copy) != required
                    or type(copy["sourceSlot"]) is not int or copy["sourceSlot"] not in (1, 2)
                    or sources[copy["sourceSlot"] - 1] != "observed"
                    or not isinstance(copy["title"], str) or not 1 <= len(copy["title"]) <= 160
                    or type(copy["year"]) is not int or not 0 <= copy["year"] <= 9999
                    or copy["files"] not in ("reported", "none", "unknown")
                    or type(copy["monitored"]) not in (bool, type(None))):
                raise invalid
            selected_resolution = (filters or {}).get("resolution")
            if selected_resolution is not None and (
                    kind != "radarr" or copy["files"] != "reported"
                    or include_resolution and copy["reportedResolution"] != (
                        None if selected_resolution == "unknown" else selected_resolution)):
                raise invalid
        if ((copy_filter == "multiple" and len(entries) < 2)
                or (copy_filter == "multiple-sources" and len({copy["sourceSlot"] for copy in entries}) < 2)):
            raise invalid
        visible_copies += len(entries)
    if (visible_copies + min_per_group * (groups - len(rows)) > copies
            or (len(rows) == groups and visible_copies != copies)):
        raise invalid
    return {key: value for key, value in result.items() if not summary or key not in ("rows", "observedAt")}


def movie_release_window(start, end, kind):
    if start is None and end is None and kind is None:
        return None
    try:
        if start is None or end is None or not 0 <= (iso_day(end) - iso_day(start)).days < 366:
            raise ValueError("invalid period")
    except (TypeError, ValueError):
        raise Refused("Indique une période de sortie ordonnée de 366 jours inclus maximum.") from None
    return {"from": start, "to": end, **({"kind": RELEASE_KINDS[kind]} if kind else {})}


def validated_season_status(result, season, missing_aired=False):
    fields = ("reported", "noFileAired", "noFileFuture", "noFileDateUnknown", "unknown")
    rows = result.get("seasonCoverage")
    seasons = result.get("seasons")
    invalid = Refused("Bilan de saison incomplet ou non reconnu.")
    if (not isinstance(rows, list) or not isinstance(seasons, list)
            or len(rows) != len(seasons) or len(rows) > EPISODE_MAX_ROWS
            or any(type(n) is not int or n < 0 for n in seasons)
            or seasons != sorted(set(seasons))):
        raise invalid
    total = 0
    selected = []
    for number, row in zip(seasons, rows):
        if (not isinstance(row, dict) or type(row.get("seasonNumber")) is not int
                or row["seasonNumber"] != number
                or any(type(row.get(field)) is not int or not 0 <= row[field] <= EPISODE_MAX_ROWS
                       for field in ("total", *fields))
                or row["total"] == 0 or sum(row[field] for field in fields) != row["total"]):
            raise invalid
        total += row["total"]
        if season is None or season == number:
            selected.append({key: row[key] for key in ("seasonNumber", "total", *fields)})
    matched_key = "noFileAired" if missing_aired else "total"
    if total > EPISODE_MAX_ROWS or sum(row[matched_key] for row in selected) != result["totalMatches"]:
        raise invalid
    return selected


def read_episodes(port, token, source, tvdb, season, page, season_status=False, missing_aired=False):
    initialize(port, token)
    selected = rpc(port, token, "tools/call", {
        "name": TOOL,
        "arguments": {"source": source, "title": f"tvdb:{tvdb}", "page": 1,
                      "includeEpisodeRefs": True},
    }, message_id=2).get("structuredContent")
    if (not isinstance(selected, dict) or selected.get("state") != "observed"
            or selected.get("kind") != "sonarr"):
        raise Refused("Catalogue Sonarr indisponible pour cette autorisation.")
    candidates = selected.get("rows")
    invalid = Refused("Série TVDB absente ou ambiguë dans ce catalogue Sonarr.")
    if (type(selected.get("totalMatches")) is not int
            or selected["totalMatches"] != 1
            or type(selected.get("page")) is not int or selected["page"] != 1
            or selected.get("nextPage") is not None
            or not isinstance(candidates, list) or len(candidates) != 1
            or not isinstance(candidates[0], dict)):
        raise invalid
    ref = candidates[0].get("episodeRef")
    if not isinstance(ref, str) or not re.fullmatch(r"eps_[A-Za-z0-9_-]{43}", ref):
        raise Refused("La référence de lecture des épisodes n’est pas disponible.")
    arguments = {"source": source, "episodeRef": ref, "page": page}
    if season is not None:
        arguments["season"] = season
    if missing_aired:
        arguments["availability"] = "noFileAired"
    result = rpc(port, token, "tools/call", {
        "name": EPISODE_TOOL, "arguments": arguments,
    }, message_id=3).get("structuredContent")
    invalid = Refused("Page d’épisodes indisponible ou non reconnue.")
    if not isinstance(result, dict) or result.get("state") != "observed":
        raise invalid
    rows, total, next_page = (result.get(key) for key in ("rows", "totalMatches", "nextPage"))
    echoed = result.get("season")
    if (type(result.get("page")) is not int or result["page"] != page
            or "season" not in result or (echoed is not None and type(echoed) is not int)
            or echoed != season or type(total) is not int or not 0 <= total <= EPISODE_MAX_ROWS
            or not isinstance(rows, list) or len(rows) != min(20, max(0, total - (page - 1) * 20))
            or next_page != (page + 1 if page * 20 < total else None)
            or (next_page is not None and type(next_page) is not int)):
        raise invalid
    fields = ("seasonNumber", "episodeNumber", "title", "monitored", "hasFile")
    projected = []
    for row in rows:
        if (not isinstance(row, dict) or any(key not in row for key in fields)
                or any(type(row[key]) is not int or row[key] < 0 for key in fields[:2])
                or (season is not None and row["seasonNumber"] != season)
                or (row["title"] is not None and (not isinstance(row["title"], str) or len(row["title"]) > 160))
                or any(row[key] is not None and type(row[key]) is not bool for key in fields[3:])):
            raise invalid
        if missing_aired and (row["hasFile"] is not False
                              or not isinstance(row.get("airDateUtc"), str)):
            raise invalid
        projected.append({key: row[key] for key in fields})
    answer = {"season": season, "page": page, "nextPage": next_page, "rows": projected}
    if missing_aired:
        answer.update({"filter": "aired-without-file", "totalMatches": total})
    if season_status or missing_aired:
        season_rows = validated_season_status(result, season, missing_aired)
        if season_status:
            answer["seasonStatus"] = season_rows
    return answer


def iso_day(value):
    if not isinstance(value, str) or not re.fullmatch(r"[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}", value):
        raise ValueError("Invalid calendar day")
    return date.fromisoformat(value)


def agenda_window(start, end):
    try:
        distance = (iso_day(end) - iso_day(start)).days
    except ValueError:
        distance = -1
    if not 0 <= distance <= 30:
        raise Refused("Indique deux dates AAAA-MM-JJ sur 31 jours UTC maximum.")
    return {"from": start, "to": end}


AGENDA_PERIODS = {"today": (0, 0), "tomorrow": (1, 1),
                  "next-7-days": (0, 6), "next-31-days": (0, 30)}


def requested_agenda_window(start, end, period, *, today=None):
    if period is None:
        return agenda_window(start, end)
    if start is not None or end is not None:
        raise Refused("Choisis un raccourci UTC ou deux dates, pas les deux.")
    day = datetime.now(timezone.utc).date() if today is None else today
    first, last = AGENDA_PERIODS[period]
    return agenda_window((day + timedelta(days=first)).isoformat(),
                         (day + timedelta(days=last)).isoformat())


AGENDA_EVENT_KINDS = ("episode", "movie-release", *RELEASE_KINDS.values())


def read_agenda(port, token, sonarr, radarr, window, page, file_state=None, event_kind=None):
    initialize(port, token)
    result = rpc(port, token, "tools/call", {
        "name": AGENDA_TOOL,
        "arguments": {
            "sonarrSource": sonarr, "radarrSource": radarr, "window": window, "page": page,
            **({"fileState": file_state} if file_state else {}),
            **({"eventKind": event_kind} if event_kind else {}),
        },
    }, message_id=2).get("structuredContent")
    invalid = Refused("Réponse de l’agenda non reconnue.")
    if not isinstance(result, dict):
        raise invalid
    sources = result.get("sources")
    if (not isinstance(sources, dict) or set(sources) != {"sonarr", "radarr"}
            or any(value not in ("observed", "unavailable") for value in sources.values())):
        raise invalid
    count = sum(value == "observed" for value in sources.values())
    state = ("unavailable", "partial", "observed")[count]
    total, rows, next_page = (result.get(key) for key in ("totalMatches", "rows", "nextPage"))
    if (result.get("state") != state or type(result.get("page")) is not int
            or result["page"] != page or type(total) is not int
            or not 0 <= total <= AGENDA_MAX_ROWS or (count == 0 and total != 0)
            or not isinstance(rows, list) or len(rows) != min(20, max(0, total - (page - 1) * 20))
            or next_page != (page + 1 if page * 20 < total else None)
            or (next_page is not None and type(next_page) is not int)):
        raise invalid
    safe_rows = []
    previous_day = window["from"]
    for row in rows:
        if not isinstance(row, dict):
            raise invalid
        day = row.get("day")
        try:
            iso_day(day)
        except ValueError:
            raise invalid from None
        if not previous_day <= day <= window["to"]:
            raise invalid
        previous_day = day
        kind = row.get("kind")
        if kind == "episode":
            air = row.get("airDateUtc")
            if (sources["sonarr"] != "observed" or not isinstance(air, str)
                    or not re.fullmatch(day + r"T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:[.][0-9]+)?Z", air)
                    or not isinstance(row.get("seriesTitle"), str)
                    or (row.get("episodeTitle") is not None
                        and not isinstance(row["episodeTitle"], str))
                    or any(type(row.get(k)) is not int or row[k] < 0
                           for k in ("seasonNumber", "episodeNumber"))
                    or any(k not in row or not (row[k] is None or type(row[k]) is bool)
                           for k in ("monitored", "hasFile"))):
                raise invalid
            try:
                datetime.fromisoformat(air[:-1] + "+00:00")
            except ValueError:
                raise invalid from None
            fields = ("seriesTitle", "seasonNumber", "episodeNumber", "episodeTitle",
                      "airDateUtc", "monitored", "hasFile")
        elif kind == "movie-release":
            if (sources["radarr"] != "observed" or not isinstance(row.get("title"), str)
                    or type(row.get("year")) is not int or type(row.get("monitored")) is not bool
                    or type(row.get("hasFile")) is not bool
                    or row.get("releaseKind") not in ("theatricalOn", "digitalOn", "physicalOn")):
                raise invalid
            fields = ("title", "year", "releaseKind", "monitored", "hasFile")
        else:
            raise invalid
        observed_file = ("unknown" if row["hasFile"] is None
                         else "reported" if row["hasFile"] else "none")
        if file_state is not None and observed_file != file_state:
            raise invalid
        if event_kind is not None and event_kind != kind and (
                kind != "movie-release" or event_kind != row["releaseKind"]):
            raise invalid
        safe_rows.append({"kind": kind, "day": day, **{k: row.get(k) for k in fields}})
    return {"state": state, "sources": sources, "page": page, "nextPage": next_page,
            "totalMatches": total, "rows": safe_rows}


def review_summary(result, agenda, expected_kind=None, episodes=False):
    # Project only validated counters and fixed statuses. A summary is not a
    # filtered copy of the server payload and never includes a query or title.
    summary = {
        "mode": "agenda" if agenda else "episodes" if episodes else "catalogue",
        "state": result["state"] if agenda else "observed",
        "page": result["page"],
        "rowCount": len(result["rows"]),
        "hasNextPage": result["nextPage"] is not None,
    }
    if agenda:
        summary["sources"] = {name: result["sources"][name] for name in ("sonarr", "radarr")}
    elif expected_kind is not None:
        summary["sourceKind"] = expected_kind
    if episodes and "filter" in result:
        summary["filter"] = result["filter"]
        summary["totalMatches"] = result["totalMatches"]
    if not episodes and not agenda and "totalMatches" in result:
        summary["totalMatches"] = result["totalMatches"]
        if "releaseCoverage" in result:
            summary["releaseCoverage"] = result["releaseCoverage"]
        if "fileCounts" in result:
            summary["fileCounts"] = result["fileCounts"]
    if episodes and "seasonStatus" in result:
        summary["seasonStatus"] = result["seasonStatus"]
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--issuer", required=True)
    parser.add_argument("--resource", required=True)
    parser.add_argument("--callback-port", type=int, default=48900)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--source")
    mode.add_argument("--agenda", action="store_true")
    mode.add_argument("--mixed-catalogue", action="store_true")
    mode.add_argument("--work-catalogue", action="store_true")
    parser.add_argument("--source-limits", action="store_true",
                        help="Signaler par source une limite de lecture du catalogue, si connue et autorisée.")
    parser.add_argument("--work-counts", action="store_true",
                        help="Compter les groupes filtrés par état du fichier avant pagination, sur les sources lues.")
    parser.add_argument("--copies", choices=("multiple", "multiple-sources"),
                        help="Limiter la médiathèque aux œuvres avec plusieurs exemplaires ou présentes sur les deux sources.")
    parser.add_argument("--compare-files", action="store_true",
                        help="Afficher la résolution, la taille déclarée et l’heure de lecture par source.")
    parser.add_argument("--extended-radarr", action="store_true",
                        help="Lire un catalogue Radarr approuvé jusqu’à 10 000 films, via --source.")
    parser.add_argument("--resolution", choices=("480", "576", "720", "1080", "2160", "unknown"),
                        help="Filtrer les fichiers Radarr déclarés dans --work-catalogue ou --extended-radarr.")
    parser.add_argument("--include-resolution", action="store_true",
                        help="Afficher la résolution déclarée des fichiers Radarr.",)
    parser.add_argument("--first-source")
    parser.add_argument("--second-source")
    parser.add_argument("--series-page", type=int)
    parser.add_argument("--films-page", type=int)
    parser.add_argument("--sonarr-source")
    parser.add_argument("--radarr-source")
    parser.add_argument("--from", dest="start")
    parser.add_argument("--to", dest="end")
    parser.add_argument("--period", choices=AGENDA_PERIODS,
                        help="Raccourci de période UTC pour l’agenda.")
    parser.add_argument("--page", type=int, default=1)
    parser.add_argument("--release-dates", action="store_true", help="Lire les dates signalées par Radarr.")
    parser.add_argument("--release-kind", choices=RELEASE_KINDS, help="Limiter la période à un type de sortie.")
    parser.add_argument("--episodes-tvdb", help="Identifiant TVDB exact pour lire les épisodes Sonarr.")
    parser.add_argument("--missing-aired", action="store_true",
                        help="Limiter la page aux épisodes déjà diffusés sans fichier déclaré.")
    parser.add_argument("--season-status", action="store_true",
                        help="Ajouter le bilan des fichiers pour les saisons Sonarr lues.")
    parser.add_argument("--season", type=int, help="Saison des épisodes, 0 pour les spéciaux.")
    parser.add_argument("--year", type=int, help="Année exacte du titre.")
    parser.add_argument("--monitoring", choices=("monitored", "unmonitored"),
                        help="Limiter la lecture aux titres suivis ou non suivis.")
    parser.add_argument("--file-state", choices=("reported", "none", "unknown"),
                        help="Filtrer l’état du fichier déclaré par la source.")
    parser.add_argument("--event-kind", choices=AGENDA_EVENT_KINDS,
                        help="Limite l’agenda aux épisodes ou à un type de sortie.")
    parser.add_argument("--title", help="Titre, tvdb:123 ou tmdb:123 dans le catalogue local.")
    parser.add_argument("--expect-kind", choices=("sonarr", "radarr"),
                        help="Confirmer que le brouillon lu correspond au type attendu.")
    parser.add_argument("--file-counts", action="store_true",
                        help="Compter les états de fichier dans tous les résultats du catalogue filtré.")
    parser.add_argument("--check-hidden-source", action="store_true",
                        help="Résumer le résultat masqué d’un test de non-divulgation contrôlé.")
    parser.add_argument("--summary", action="store_true",
                        help="Afficher uniquement l’état de lecture et les compteurs, sans titres.")
    args = parser.parse_args()
    try:
        issuer_port = loopback_port(args.issuer, "")
        resource_port = loopback_port(args.resource, "/mcp")
        if not 1024 <= args.callback_port <= 65535 or len({issuer_port, resource_port, args.callback_port}) != 3:
            raise Refused("Choisis un port de retour local distinct, entre 1024 et 65535.")
        episodes = args.episodes_tvdb is not None
        if args.extended_radarr and (
                args.source is None or episodes or args.check_hidden_source
                or args.expect_kind == "sonarr"):
            raise Refused("--extended-radarr nécessite une source Radarr unique et une lecture de catalogue.")
        if not args.mixed_catalogue and (args.series_page is not None or args.films_page is not None):
            raise Refused("--series-page et --films-page sont réservés à --mixed-catalogue.")
        title = None if args.title is None else args.title.strip()
        if title is not None and not 1 <= len(title) <= 100:
            raise Refused("Indique un titre ou un identifiant de 1 à 100 caractères.")
        if args.mixed_catalogue and (
                args.page != 1 or episodes or args.release_dates or args.file_counts
                or args.check_hidden_source or args.expect_kind is not None
                or args.start is not None or args.end is not None):
            raise Refused("Pour --mixed-catalogue, utilise les filtres communs et les pages séparées.")
        if (args.event_kind is not None or args.period is not None) and not args.agenda:
            raise Refused("--event-kind et --period sont réservés à --agenda.")
        if args.check_hidden_source and (
            args.agenda or args.page != 1 or any(value is not None for value in (
                args.title, args.expect_kind, args.year, args.monitoring, args.file_state,
                args.start, args.end, args.release_kind, args.episodes_tvdb, args.season,
            )) or any((args.release_dates, args.file_counts, args.summary,
                       args.missing_aired, args.season_status))
        ):
            raise Refused("--check-hidden-source exige une lecture simple du catalogue, sans option de résultat.")
        if args.file_counts and (episodes or args.agenda):
            raise Refused("--file-counts est réservé au catalogue.")
        filters = {key: value for key, value in (
            ("year", args.year), ("monitoring", args.monitoring),
            ("fileState", args.file_state),
        ) if value is not None}
        if (episodes and filters) or (args.agenda and (args.year is not None or args.monitoring is not None)):
            raise Refused("Ces filtres sont réservés au catalogue, sauf --file-state dans l’agenda.")
        if args.year is not None and not 1 <= args.year <= 9999:
            raise Refused("Indique une année de 1 à 9999.")
        release_window = None
        if args.release_dates:
            if episodes or args.agenda or args.expect_kind == "sonarr":
                raise Refused("--release-dates est réservé au catalogue Radarr.")
            release_window = movie_release_window(args.start, args.end, args.release_kind)
        elif args.release_kind is not None:
            raise Refused("--release-kind nécessite --release-dates et une période.")
        if (args.season is not None or args.season_status or args.missing_aired) and not episodes:
            raise Refused("Le filtre et les options de saison nécessitent --episodes-tvdb.")
        if episodes:
            if (args.agenda or args.title is not None or args.expect_kind == "radarr"
                    or not re.fullmatch(r"[1-9][0-9]{0,9}", args.episodes_tvdb)
                    or int(args.episodes_tvdb) > 2147483647
                    or (args.season is not None and not 0 <= args.season <= 2147483647)):
                raise Refused("Indique un identifiant TVDB entier et, si souhaité, une saison Sonarr valide.")
        if args.source_limits:
            if not args.work_catalogue:
                raise Refused("--source-limits nécessite --work-catalogue.")
            filters["includeSourceLimits"] = True
        if args.work_counts:
            if not args.work_catalogue:
                raise Refused("--work-counts nécessite --work-catalogue.")
            filters["includeWorkCounts"] = True
        if args.copies is not None:
            if not args.work_catalogue:
                raise Refused("--copies nécessite --work-catalogue.")
            filters["copies"] = args.copies
        if args.resolution is not None:
            if not (args.work_catalogue or args.extended_radarr) or args.file_state not in (None, "reported"):
                raise Refused("--resolution nécessite --work-catalogue ou --extended-radarr et des fichiers déclarés.")
            filters["resolution"] = ("unknown" if args.resolution == "unknown" else int(args.resolution))
        if args.compare_files and (not args.work_catalogue or args.summary):
            raise Refused("--compare-files nécessite --work-catalogue sans --summary.")
        if args.include_resolution and (not (args.work_catalogue or args.extended_radarr) or args.summary):
            raise Refused("--include-resolution nécessite --work-catalogue ou --extended-radarr sans --summary.")
        if not args.work_catalogue and (args.first_source is not None or args.second_source is not None):
            raise Refused("--first-source et --second-source sont réservés à --work-catalogue.")
        if args.work_catalogue:
            if (not all(value and re.fullmatch(SOURCE_PATTERN, value)
                        for value in (args.first_source, args.second_source))
                    or args.first_source == args.second_source or not 1 <= args.page <= 52
                    or any(value is not None for value in (args.sonarr_source, args.radarr_source,
                           args.start, args.end, args.expect_kind))
                    or episodes or args.release_dates or args.file_counts or args.check_hidden_source):
                raise Refused("Indique deux brouillons exacts et distincts, une page de 1 à 52 et les filtres de médiathèque.")
        elif args.agenda or args.mixed_catalogue:
            if args.expect_kind is not None:
                raise Refused("--expect-kind est réservé à la lecture d’un catalogue.")
            if (not all(value and re.fullmatch(SOURCE_PATTERN, value)
                        for value in (args.sonarr_source, args.radarr_source))
                    or args.sonarr_source == args.radarr_source):
                raise Refused("Indique deux brouillons exacts et distincts, Sonarr et Radarr.")
            if args.agenda:
                if args.title is not None or not 1 <= args.page <= AGENDA_MAX_PAGE:
                    raise Refused("Page de l’agenda invalide ou filtre titre réservé au catalogue.")
                window = requested_agenda_window(args.start, args.end, args.period)
            else:
                series_page = 1 if args.series_page is None else args.series_page
                films_page = 1 if args.films_page is None else args.films_page
                if not all(1 <= page <= 26 for page in (series_page, films_page)):
                    raise Refused("Chaque page du catalogue doit être comprise entre 1 et 26.")
        else:
            if (args.sonarr_source is not None or args.radarr_source is not None
                    or (not args.release_dates and (args.start is not None or args.end is not None))):
                raise Refused("Ces options nécessitent --agenda ou --mixed-catalogue.")
            if not re.fullmatch(SOURCE_PATTERN, args.source):
                raise Refused("Copie l’identifiant exact du brouillon à lire.")
            max_page = (EPISODE_MAX_ROWS + 19) // 20 if episodes else 500 if args.extended_radarr else 26
            if not 1 <= args.page <= max_page:
                raise Refused(f"La page doit être comprise entre 1 et {max_page}.")
        verifier = token_urlsafe(32)
        code, redirect = authorize(args.issuer, args.resource, args.callback_port, verifier)
        token = exchange(issuer_port, args.resource, code, redirect, verifier)
        if args.work_catalogue:
            result = read_work_catalogue(resource_port, token, args.first_source, args.second_source,
                                         args.page, title, filters, args.summary, args.include_resolution,
                                         compare_files=args.compare_files)
        elif args.mixed_catalogue:
            result = read_mixed_catalogue(resource_port, token, args.sonarr_source, args.radarr_source,
                                          series_page, films_page, title, filters, args.summary)
        elif args.agenda:
            result = read_agenda(resource_port, token, args.sonarr_source, args.radarr_source,
                                 window, args.page, args.file_state, args.event_kind)
        elif episodes:
            result = read_episodes(resource_port, token, args.source, int(args.episodes_tvdb),
                                   args.season, args.page, args.season_status, args.missing_aired)
        else:
            result = read_page(resource_port, token, args.source, args.page, title,
                               "radarr" if args.release_dates or args.extended_radarr else args.expect_kind,
                               args.release_dates, release_window, filters, args.file_counts,
                               args.extended_radarr, args.include_resolution)
        if args.check_hidden_source:
            raise Refused("Le catalogue est lisible : aucun résumé de non-divulgation produit.")
        print(json.dumps(review_summary(result, args.agenda, "sonarr" if episodes else "radarr" if args.release_dates or args.extended_radarr else args.expect_kind,
                                        episodes=episodes) if args.summary and not (args.mixed_catalogue or args.work_catalogue) else result,
                         indent=2, ensure_ascii=True))
        return 0
    except SourceNotVisible as exc:
        if args.check_hidden_source:
            print(json.dumps({"schemaVersion": 1, "mode": "hidden-source-check",
                              "state": "not-visible"}))
        print(str(exc), file=sys.stderr)
    except Refused as exc:
        print(str(exc), file=sys.stderr)
    except (OSError, HTTPException, ValueError):
        print("Échange local non confirmé. Vérifie les ports, la session et le consentement.", file=sys.stderr)
    except KeyboardInterrupt:
        print("Essai annulé.", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())
