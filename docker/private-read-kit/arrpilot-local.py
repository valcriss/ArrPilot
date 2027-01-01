"""Start one explicit step of a verified private ArrPilot trial on Linux."""
import argparse
import getpass
from hashlib import sha256
import ipaddress
import json
import os
from pathlib import Path
import platform
import re
import ssl
import stat
import subprocess
import sys
import tempfile
from urllib.parse import urlsplit
import warnings

KIT_FILES = ("docker-compose.yml", "private-read.compose.yaml", ".env.example",
             "README.md", "REVISION", "arrpilot-local.py", "arrpilot-mcp-check.py")
ENV_KEYS = {"ARRPILOT_INSTALL_SERVER_IMAGE", "ARRPILOT_INSTALL_INIT_IMAGE",
            "ARRPILOT_INSTALL_INTERNAL_PORT"}
ARCHITECTURES = {"x86_64": "amd64", "aarch64": "arm64"}
DRAFT_ID = r"arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
PRIVATE_NETWORKS = tuple(ipaddress.ip_network(block) for block in (
    "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fd00::/8",
))
RESERVED_IPV6 = ipaddress.ip_network("fd00:ec2::/32")


class Refused(Exception):
    pass


def regular_file(path, private=False):
    mode = path.lstat().st_mode
    if not stat.S_ISREG(mode) or (private and mode & 0o077):
        raise Refused("Un fichier requis doit être régulier, sans lien et privé si nécessaire.")
    return path


def mount_path(value, private=True):
    path = Path(value)
    def valid(path):
        return ":" not in path and all(ord(ch) >= 32 for ch in path)

    if not path.is_absolute() or not valid(value):
        raise Refused("Utilise un chemin absolu sans deux-points ni caractère de contrôle.")
    resolved = str(regular_file(path, private=private).resolve(strict=True))
    if not valid(resolved):
        raise Refused("Le chemin résolu n’est pas utilisable comme montage Docker.")
    return resolved


def verified_revision(root):
    checksums = []
    for name in sorted(KIT_FILES):
        data = regular_file(root / name).read_bytes()
        checksums.append(f"{sha256(data).hexdigest()}  {name}\n")
    actual = regular_file(root / "SHA256SUMS").read_text(encoding="ascii")
    if actual != "".join(checksums):
        raise Refused("Le kit ne correspond plus au manifeste vérifié.")
    revision = (root / "REVISION").read_text(encoding="ascii").strip()
    if not re.fullmatch(r"[a-f0-9]{40}", revision):
        raise Refused("La révision du kit est invalide.")
    return revision


def selected_images(root):
    values = {}
    try:
        config = regular_file(root / ".env")
    except FileNotFoundError:
        raise Refused("Configuration .env absente : copie .env.example et renseigne les deux images locales.") from None
    for line in config.read_text(encoding="ascii").splitlines():
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        key, sep, value = line.partition("=")
        if not sep or key not in ENV_KEYS or key in values:
            raise Refused("Le .env doit être une copie complétée du modèle, sans secret.")
        values[key] = value
    runtime = values.get("ARRPILOT_INSTALL_SERVER_IMAGE", "")
    initializer = values.get("ARRPILOT_INSTALL_INIT_IMAGE", "")
    port = values.get("ARRPILOT_INSTALL_INTERNAL_PORT", "8080")
    for image in (runtime, initializer):
        if not re.fullmatch(r"[a-z0-9][a-zA-Z0-9./_:@-]{1,253}", image) or not (
            re.search(r"@sha256:[a-f0-9]{64}$", image) or
            re.search(r":[a-zA-Z0-9_][a-zA-Z0-9_.-]*$", image.rsplit("/", 1)[-1])
        ) or image.endswith(":latest"):
            raise Refused("Indique les références exactes des deux images locales (pas latest).")
    if not re.fullmatch(r"[0-9]{1,5}", port) or not 1 <= int(port) <= 65535:
        raise Refused("Le port interne du .env est invalide.")
    return config, runtime, initializer


MOUNT_ROLES = (
    ("key", "Clé d’installation", "/run/arrpilot-key", True),
    ("approvals", "Approbations", "/run/arrpilot-approvals.json", True),
    ("ca", "Certificats CA", "/run/arrpilot-source-ca.pem", False),
)
MOUNT_PROBE = """
const fs = require('node:fs');
const paths = ['/run/arrpilot-key', '/run/arrpilot-approvals.json', '/run/arrpilot-source-ca.pem'];
for (const value of process.argv.slice(1)) {
  const role = Number(value);
  try {
    const fd = fs.openSync(paths[role], fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    try {
      if (!fs.fstatSync(fd).isFile()) process.exitCode = 20 + role;
    } finally { fs.closeSync(fd); }
  } catch { process.exitCode = 20 + role; }
  if (process.exitCode) break;
}
"""


def probe_mounts(args, image_id, env):
    command = [
        "docker", "run", "--rm", "--pull", "never", "--network", "none",
        "--read-only", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--user", "10001:10001", "--no-healthcheck", "--entrypoint", "node",
    ]
    supplied = []
    for index, (option, _, target, private) in enumerate(MOUNT_ROLES):
        value = getattr(args, option)
        if value is None:
            continue
        path = mount_path(value, private)
        if "," in path or '"' in path:
            raise Refused("Pour le contrôle des montages, utilise un chemin sans virgule ni guillemet.")
        command.extend(("--mount", f"type=bind,source={path},target={target},readonly"))
        supplied.append(str(index))
    if not supplied:
        raise Refused("Indique au moins un fichier avec --key, --approvals ou --ca.")
    try:
        code = subprocess.run(
            command + [image_id, "-e", MOUNT_PROBE, *supplied],
            check=False, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            timeout=20,
        ).returncode
    except (OSError, subprocess.SubprocessError):
        raise Refused("Contrôle des montages interrompu ou moteur Docker indisponible.") from None
    if 20 <= code < 20 + len(MOUNT_ROLES):
        role = MOUNT_ROLES[code - 20][1]
        raise Refused(f"{role} : montage illisible pour l’utilisateur ArrPilot (UID 10001).")
    if code != 0:
        raise Refused("Docker n’a pas pu lancer le contrôle isolé. Vérifie le moteur et l’existence des fichiers.")
    for index in supplied:
        print(f"{MOUNT_ROLES[int(index)][1]} : montage lisible par l’utilisateur ArrPilot.")
    print("Contrôle des montages terminé : aucun réseau, service ArrPilot ni volume de projet.")


def launch(args, root):
    json_status = getattr(args, "json_status", False)
    if json_status and args.step != "status":
        raise Refused("--json est réservé à l’étape status.")
    architecture = ARCHITECTURES.get(platform.machine())
    if sys.platform != "linux" or architecture is None:
        raise Refused("Ce lanceur est réservé à Docker Engine sur Linux AMD64 ou ARM64.")
    if not re.fullmatch(r"arrpilot-essai-[a-z0-9][a-z0-9-]{0,28}", args.project):
        raise Refused("Choisis un nouveau projet nommé arrpilot-essai- suivi d’un identifiant.")
    revision = verified_revision(root)
    config, runtime, initializer = selected_images(root)
    if args.step in ("totp", "rotate-totp", "create-account", "disable-account", "reset-password", "issue-invitation", "cancel-invitation", "issue-password-reset", "cancel-password-reset", "recovery-codes", "accept-invitation", "setup", "read", "mcp") and not args.key:
        raise Refused("Indique le fichier privé de la clé avec --key.")
    if args.step in ("read", "mcp") and not args.approvals:
        raise Refused("Indique le fichier privé d’approbation avec --approvals.")
    if (args.key and args.step not in ("totp", "rotate-totp", "create-account", "disable-account", "reset-password", "issue-invitation", "cancel-invitation", "issue-password-reset", "cancel-password-reset", "recovery-codes", "accept-invitation", "setup", "read", "mcp", "status", "check-mounts")) or (
        (args.approvals or args.ca) and args.step not in ("read", "mcp", "status", "check-mounts")
    ):
        raise Refused("Ces fichiers ne sont pas utilisés par cette étape.")
    mounts = []
    for source, target, var, private in (
        (args.key, "/run/arrpilot-key", "ARRPILOT_ENCRYPTION_KEY_FILE", True),
        (args.approvals, "/run/arrpilot-approvals.json", "ARRPILOT_PRIVATE_ARR_APPROVAL_FILE", True),
        (args.ca, "/run/arrpilot-source-ca.pem", "NODE_EXTRA_CA_CERTS", False),
    ):
        if source and args.step not in ("status", "check-mounts"):
            mounts.extend(("--volume", f"{mount_path(source, private)}:{target}:ro",
                           "--env", f"{var}={target}"))

    mcp = (
        ("ARRPILOT_PRIVATE_MCP_ACCOUNT", getattr(args, "account", None), r"[A-Za-z0-9_-]{1,128}"),
        ("ARRPILOT_PRIVATE_MCP_CLIENT", getattr(args, "client", None), r"[A-Za-z0-9][A-Za-z0-9_-]{2,59}"),
        ("ARRPILOT_PRIVATE_MCP_CALLBACK", getattr(args, "callback", None), r"http://127[.]0[.]0[.]1:[1-9][0-9]{0,4}/[A-Za-z0-9_/-]{1,200}"),
    )
    drafts = getattr(args, "draft", None)
    if args.step == "mcp":
        if any(not value or not re.fullmatch(pattern, value) for _, value, pattern in mcp):
            raise Refused("Indique le compte, le client et le retour IPv4 local exacts pour le MCP.")
        if not drafts or len(drafts) not in (1, 2) or len(set(drafts)) != len(drafts) or any(
            not re.fullmatch(DRAFT_ID, draft)
            for draft in drafts
        ):
            raise Refused("Indique un ou deux brouillons approuvés distincts avec --draft.")
        for name, value, _ in mcp:
            mounts.extend(("--env", f"{name}={value}"))
        mounts.extend(("--env", "ARRPILOT_PRIVATE_MCP_DRAFTS=" + ",".join(drafts)))
    elif drafts or any(value is not None for _, value, _ in mcp):
        raise Refused("Les paramètres MCP sont réservés à l’étape mcp.")

    env = {k: v for k, v in os.environ.items()
           if not k.startswith(("COMPOSE_", "ARRPILOT_")) and k != "DOCKER_DEFAULT_PLATFORM"}

    def inspect(hint, *cmd):
        try:
            return subprocess.run(
                ["docker", *cmd], check=True, stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL, env=env, text=True, timeout=15,
            ).stdout.strip()
        except FileNotFoundError:
            raise Refused("Commande docker introuvable : installe le client Docker sur cet hôte Linux.") from None
        except (OSError, UnicodeError, subprocess.SubprocessError):
            # The daemon may include credentials, paths or endpoint names in its
            # output. Use only a fixed remedy from the failed stage.
            raise Refused(hint) from None

    endpoint = env.get("DOCKER_HOST")
    context = env.get("DOCKER_CONTEXT")
    if context or not endpoint:
        hint = "Contexte Docker illisible : sélectionne un contexte Linux local et vérifie DOCKER_HOST/DOCKER_CONTEXT."
        endpoint = inspect(hint, "context", "inspect", context or inspect(hint, "context", "show"),
                           "--format", "{{.Endpoints.docker.Host}}")
    if not endpoint.startswith("unix:///"):
        raise Refused("Le contexte Docker doit pointer vers un socket Unix local.")
    engine = inspect("Moteur Docker inaccessible : vérifie que le moteur local tourne et que ce compte peut utiliser son socket.",
                     "info", "--format", "{{.OSType}}/{{.Architecture}}")
    if engine not in (f"linux/{platform.machine()}", f"linux/{architecture}"):
        raise Refused("Le moteur Docker ne correspond pas à l’architecture Linux hôte.")
    inspect("Plugin Docker Compose indisponible : vérifie que docker compose version fonctionne sur cet hôte.",
            "compose", "version", "--short")
    ids = []
    for image, role, label in ((runtime, "server", "serveur"), (initializer, "initializer", "initialisation")):
        metadata = inspect(
            f"Image locale ({label}) inaccessible : vérifie la référence dans .env et charge la paire vérifiée du kit.",
            "image", "inspect", "--format",
            '{{.Id}} {{.Os}} {{.Architecture}} {{index .Config.Labels "org.opencontainers.image.revision"}} {{index .Config.Labels "org.arrpilot.kit.role"}}',
            image,
        ).split()
        if len(metadata) != 5 or not re.fullmatch(r"sha256:[a-f0-9]{64}", metadata[0]) or (
            metadata[1:] != ["linux", architecture, revision, role]
        ):
            raise Refused(f"Image locale ({label}) incompatible : vérifie la révision, l’architecture et le rôle du kit.")
        ids.append(metadata[0])
    if ids[0] == ids[1]:
        raise Refused("Les deux images locales doivent être distinctes.")

    if args.step == "check-mounts":
        return probe_mounts(args, ids[0], env)

    project = args.project
    volume = project + "_installation-data"
    state_hint = "État du projet Docker illisible : vérifie l’accès aux conteneurs et volumes du moteur local."
    containers = inspect(state_hint, "ps", "-aq" if args.step == "init" else "-q",
                         "--filter", f"label=com.docker.compose.project={project}")
    found = inspect(state_hint, "volume", "ls", "--filter", f"name=^{volume}$", "--format", "{{.Name}}")
    if containers and args.step != "status":
        raise Refused("Arrête les conteneurs du projet avant de poursuivre.")
    if args.step == "init" and found:
        raise Refused("Ce volume existe déjà : choisis un nouveau nom pour l’initialisation.")
    if found or containers or args.step not in ("check", "init", "status"):
        if found != volume or inspect(
            state_hint, "volume", "inspect", "--format",
            '{{.Driver}} {{index .Labels "com.docker.compose.project"}} {{index .Labels "com.docker.compose.volume"}} {{json .Options}}',
            volume,
        ) not in (f"local {project} installation-data null", f"local {project} installation-data {{}}"):
            raise Refused("Le volume d’essai attendu n’est pas reconnu. Initialise d’abord un projet neuf.")

    base = ["docker", "compose", "--project-directory", str(root), "--project-name", project,
            "--env-file", str(config), "-f", str(root / "docker-compose.yml"),
            "-f", str(root / "private-read.compose.yaml")]
    if args.step in ("check", "status"):
        inspect("Configuration Compose refusée : vérifie les fichiers du kit et les valeurs de .env.",
                *base[1:], "--profile", "maintenance", "--profile", "operator",
                "--profile", "private-web", "config", "--quiet")
        if args.step == "status":
            if json_status:
                formats = report_local_files(args, quiet=True)
                print(json.dumps({
                    "schemaVersion": 1,
                    "architecture": architecture,
                    "kit": "verified",
                    "images": "verified",
                    "compose": "verified",
                    "volume": "recognized" if found else "missing",
                    "container": "running" if containers else "not-running",
                    "files": formats,
                    "notChecked": ["mounts", "account", "second-factor", "approvals-active", "source-read"],
                    "next": ("use-active-session" if containers
                             else "resume-existing-trial" if found else "initialize-new-trial"),
                }, sort_keys=True))
                return
            print("Kit, images Linux locales et configuration Compose : vérifiés.")
            print("Volume d’essai : reconnu." if found else "Volume d’essai : absent.")
            print("Projet : conteneur en cours d’exécution." if containers
                  else "Projet : aucun conteneur en cours d’exécution.")
            report_local_files(args, include_missing=True)
            print("Non vérifiés : montage effectif, compte, second facteur, approbation active et lecture des sources.")
            if containers:
                print("Suite : utilise la session privée déjà ouverte. Ne lance pas un second conteneur.")
            elif not found:
                print("Suite : lance init uniquement pour un nouveau projet d’essai.")
            else:
                print("Suite : reprends l’étape du guide où tu t’es arrêté. Ne relance pas init.")
            return
        print("Kit et images locales vérifiés. Aucun service lancé.")
        if found:
            print("Volume d’essai existant reconnu : ne relance pas init pour ce projet.")
        else:
            print("Aucun volume d’essai : lance init seulement si tu veux créer un nouveau projet.")
        return
    if not sys.stdin.isatty():
        raise Refused("Lance cette étape dans un terminal privé interactif.")
    service, command = {
        "init": ("first-run", []),
        "token": ("operator", ["bootstrap-token"]),
        "admin": ("operator", ["bootstrap-terminal"]),
        "totp": ("operator", ["totp-terminal"]),
        "rotate-totp": ("operator", ["totp-rotate-terminal"]),
        "create-account": ("operator", ["account-create-terminal"]),
        "disable-account": ("operator", ["account-disable-terminal"]),
        "reset-password": ("operator", ["password-reset-terminal"]),
        "issue-invitation": ("operator", ["invitation-issue-terminal"]),
        "cancel-invitation": ("operator", ["invitation-cancel-terminal"]),
        "issue-password-reset": ("operator", ["password-reset-issue-terminal"]),
        "cancel-password-reset": ("operator", ["password-reset-cancel-terminal"]),
        "recovery-codes": ("operator", ["recovery-codes-terminal"]),
        "accept-invitation": ("operator", ["invitation-accept-terminal"]),
        "setup": ("private-web", ["source-setup-serve"]),
        "read": ("private-web", ["source-setup-serve"]),
        "mcp": ("private-web", ["mcp-trial-serve"]),
    }[args.step]
    run = base + ["run", "--rm", "--no-deps", "--pull", "never"]
    if service == "private-web":
        run.extend(("--name", f"{project}-private-web"))
    os.execvpe("docker", run + mounts + [service] + command, env)


def approval_address(value):
    try:
        addr = ipaddress.ip_address(value)
    except ValueError:
        raise Refused("Indique une adresse IP privée vérifiée, sans nom DNS.") from None
    if isinstance(addr, ipaddress.IPv6Address) and (
        addr.scope_id is not None or addr in RESERVED_IPV6
    ):
        raise Refused("Cette adresse IPv6 ne peut pas être utilisée.")
    if not any(addr in block for block in PRIVATE_NETWORKS):
        raise Refused("Indique une adresse IP privée autorisée, vérifiée indépendamment.")
    return addr


def approval_url(value, addr):
    # Accept a conservative subset of the server's canonical HTTPS URLs. Do
    # not rewrite the URL from the draft, resolve DNS or infer the private pin.
    if len(value) > 2048 or not re.fullmatch(r"https://[a-z0-9.:\[\]-]+/[a-zA-Z0-9_/-]*", value):
        raise Refused("Recopie l’URL HTTPS exacte de la fiche du brouillon.")
    try:
        url = urlsplit(value)
        port = url.port
        hostname = url.hostname or ""
    except ValueError:
        raise Refused("L’URL HTTPS du brouillon n’est pas utilisable.") from None
    if len(url.path) > 256 or not re.fullmatch(r"(?:/[a-zA-Z0-9_-]+)*/?", url.path):
        raise Refused("Le chemin de l’URL HTTPS n’est pas utilisable.")
    try:
        literal = ipaddress.ip_address(hostname)
    except ValueError:
        literal = None
    if literal is not None:
        if literal != addr:
            raise Refused("L’adresse IP de l’URL et l’adresse vérifiée doivent correspondre.")
        authority = f"[{literal}]" if literal.version == 6 else str(literal)
    else:
        label = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
        if len(hostname) > 253 or not re.fullmatch(fr"{label}(?:[.]{label})*", hostname):
            raise Refused("Le nom d’hôte HTTPS du brouillon n’est pas utilisable.")
        if re.fullmatch(r"(?:[0-9]+|0x[0-9a-f]+)", hostname.rsplit(".", 1)[-1]):
            raise Refused("L’hôte numérique doit être une adresse IP canonique.")
        authority = hostname
    if port not in (None, 443):
        authority += f":{port}"
    if port == 0 or url.netloc != authority:
        raise Refused("Recopie l’adresse HTTPS canonique indiquée dans le brouillon.")


def read_hidden_key(prompt):
    # getpass normally falls back to echoing input if it cannot disable echo.
    # Convert that warning into an exception before fallback asks for the key.
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        try:
            return getpass.getpass(prompt)
        except getpass.GetPassWarning:
            raise Refused("Impossible de masquer la saisie dans ce terminal.") from None


def prepare_approvals(args, root, ask=input, ask_key=read_hidden_key):
    if sys.platform != "linux":
        raise Refused("Ce contrôle local est prévu pour Linux.")
    verified_revision(root)
    if not sys.stdin.isatty() or not sys.stderr.isatty():
        raise Refused("Lance cette étape dans un terminal privé interactif, sans redirection.")
    path = Path(args.output)
    if not path.is_absolute() or ":" in args.output or any(ord(ch) < 32 for ch in args.output):
        raise Refused("Indique un chemin absolu utilisable pour le nouveau fichier.")
    parent = path.parent
    info = parent.stat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise Refused("Utilise un répertoire privé (0700) qui t’appartient.")
    if path.exists() or path.is_symlink():
        raise Refused("Le fichier existe déjà et ne sera pas remplacé.")
    rows = []
    for index in range(args.count):
        print(f"Source {index + 1}/{args.count} :")
        draft = ask("Identifiant exact du brouillon : ")
        if not re.fullmatch(DRAFT_ID, draft) or any(row["draftId"] == draft for row in rows):
            raise Refused("Indique un identifiant de brouillon exact et distinct.")
        url = ask("URL HTTPS exacte du brouillon : ")
        addr = approval_address(ask("IP privée vérifiée indépendamment : "))
        approval_url(url, addr)
        if ask("Confirmer cette source et cette adresse (OUI) : ") != "OUI":
            raise Refused("Préparation annulée ; aucun fichier créé.")
        key = ask_key("Clé API exacte (saisie masquée) : ")
        try:
            if not re.fullmatch(r"[!-~]{1,512}", key):
                raise Refused("La clé doit être saisie telle quelle, sans espaces ni retour à la ligne.")
            fingerprint = sha256(key.encode("ascii")).hexdigest()
        finally:
            del key
        rows.append(dict(draftId=draft, baseUrl=url, address=str(addr), keySha256=fingerprint))
    data = json.dumps(dict(version=1, sources=rows), indent=2) + "\n"
    temp = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="ascii", dir=parent, delete=False) as handle:
            temp = handle.name
            handle.write(data)
        os.link(temp, path)
    except FileExistsError:
        raise Refused("Le fichier existe déjà et ne sera pas remplacé.") from None
    finally:
        if temp is not None:
            os.unlink(temp)
    print("Fichier privé préparé. Aucune source contactée ; aucune clé enregistrée.")


def bounded_local_file(value, role, limit, private=True):
    path = Path(value)
    if not path.is_absolute() or ":" in value or any(ord(ch) < 32 for ch in value):
        raise Refused(f"{role} : indique un chemin absolu utilisable.")
    try:
        # Validate the opened descriptor; never follow the final symlink or
        # wait on a FIFO. This host-side check does not pin a later mount.
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd, "rb") as handle:
            before = os.fstat(handle.fileno())
            if (not stat.S_ISREG(before.st_mode) or before.st_nlink != 1
                or (private and before.st_mode & 0o077)):
                raise Refused(f"{role} : utilise un fichier régulier sans lien"
                              + (", en mode privé." if private else "."))
            if not 1 <= before.st_size <= limit:
                raise Refused(f"{role} : fichier vide ou trop volumineux.")
            data = bytearray(limit + 1)
            count = handle.readinto(data)
            after = os.fstat(handle.fileno())
            if count != before.st_size or (
                before.st_size, before.st_mtime_ns, before.st_ctime_ns
            ) != (after.st_size, after.st_mtime_ns, after.st_ctime_ns):
                data[:] = b"\0" * len(data)
                raise Refused(f"{role} : le fichier a changé pendant le contrôle.")
            del data[count:]
            return data
    except FileNotFoundError:
        raise Refused(f"{role} : fichier introuvable.") from None
    except OSError:
        raise Refused(f"{role} : fichier illisible par le compte hôte ou lien refusé.") from None


def unique_json_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate key")
        result[key] = value
    return result


def check_approval_document(data, expected_drafts=None):
    try:
        document = json.loads(data.decode("utf-8"), object_pairs_hook=unique_json_object)
        if (type(document) is not dict or set(document) != {"version", "sources"}
            or type(document["version"]) is not int or document["version"] != 1
            or type(document["sources"]) is not list or not 1 <= len(document["sources"]) <= 16):
            raise ValueError("invalid format")
        ids = set()
        for row in document["sources"]:
            if (type(row) is not dict or set(row) != {"draftId", "baseUrl", "address", "keySha256"}
                or any(type(value) is not str for value in row.values())
                or not re.fullmatch(DRAFT_ID, row["draftId"]) or row["draftId"] in ids
                or not re.fullmatch(r"[a-f0-9]{64}", row["keySha256"])):
                raise ValueError("invalid source")
            approval_url(row["baseUrl"], approval_address(row["address"]))
            ids.add(row["draftId"])
    except (ValueError, Refused, RecursionError):
        raise Refused("Approbations : format invalide. Vérifie les brouillons, les IP privées et les empreintes.") from None
    if expected_drafts is not None and ids != expected_drafts:
        raise Refused("Approbations : la sélection ne correspond pas exactement aux brouillons attendus.")
    return len(ids)


def check_files(args, root):
    if sys.platform != "linux":
        raise Refused("Ce contrôle local est prévu pour Linux.")
    verified_revision(root)
    if not (args.key or args.approvals or args.ca):
        raise Refused("Indique au moins un fichier avec --key, --approvals ou --ca.")
    supplied = getattr(args, "expect_draft", None)
    if supplied is not None and (
        not args.approvals or not 1 <= len(supplied) <= 16
        or any(not re.fullmatch(DRAFT_ID, draft) for draft in supplied)
        or len(set(supplied)) != len(supplied)
    ):
        raise Refused("Approbations : indique le fichier et des identifiants de brouillon valides et distincts.")
    expected = frozenset(supplied) if supplied is not None else None
    report_local_files(args, expected_drafts=expected)
    if expected is not None:
        print("Approbations : sélection exacte des brouillons vérifiée.")
    print("Contrôle local uniquement : aucun démarrage, montage ni accès aux sources.")


def report_local_files(args, include_missing=False, expected_drafts=None, quiet=False):
    formats = {}
    out = (lambda _message: None) if quiet else print
    for field, role, value, limit, private in (
        ("key", "Clé d’installation", args.key, 66, True),
        ("approvals", "Approbations", args.approvals, 16384, True),
        ("ca", "Certificats CA", args.ca, 262144, False),
    ):
        if value is None:
            formats[field] = "not-supplied"
            if include_missing:
                out(f"{role} : fichier non fourni au contrôle.")
            continue
        data = bounded_local_file(value, role, limit, private)
        try:
            if role == "Clé d’installation":
                if not re.fullmatch(rb"[a-f0-9]{64}(?:\r?\n)?", data):
                    raise Refused("Clé d’installation : format invalide (64 chiffres hexadécimaux minuscules attendus).")
                out("Clé d’installation : format vérifié.")
            elif role == "Approbations":
                out(f"Approbations : format vérifié ({check_approval_document(data, expected_drafts)} source(s)).")
            else:
                try:
                    pem = data.decode("ascii")
                    cert = r"-----BEGIN CERTIFICATE-----\s+[A-Za-z0-9+/=\r\n]+-----END CERTIFICATE-----"
                    if not re.fullmatch(fr"\s*(?:{cert}\s*)+", pem):
                        raise ValueError("not a certificate bundle")
                    ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT).load_verify_locations(cadata=pem)
                except (ValueError, ssl.SSLError):
                    raise Refused("Certificats CA : utilise un fichier PEM de certificats publics uniquement.") from None
                out("Certificats CA : format PEM vérifié.")
            formats[field] = "format-verified"
        finally:
            data[:] = b"\0" * len(data)

    return formats


def first_read_summary(path, kind):
    message = f"{kind} : fournis uniquement le JSON de synthèse de la première page du catalogue."
    try:
        def unique_object(pairs):
            obj = dict(pairs)
            if len(obj) != len(pairs):
                raise ValueError("duplicate key")
            return obj

        with regular_file(Path(path)).open("rb") as stream:
            raw = stream.read(1025)
        if len(raw) > 1024:
            raise ValueError("oversized summary")
        row = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_object)
    except (OSError, ValueError, RecursionError):
        raise Refused(message) from None
    if (not isinstance(row, dict)
            or set(row) != {"mode", "state", "page", "rowCount", "hasNextPage", "sourceKind"}
            or row["mode"] != "catalogue" or row["state"] != "observed"
            or row["sourceKind"] != kind or type(row["page"]) is not int or row["page"] != 1
            or type(row["rowCount"]) is not int or not 0 <= row["rowCount"] <= 20
            or type(row["hasNextPage"]) is not bool
            or (row["hasNextPage"] and row["rowCount"] != 20)):
        raise Refused(message)
    return {key: row[key] for key in ("state", "rowCount", "hasNextPage")}


def first_trial_installation(path):
    message = "Installation : fournis uniquement le JSON produit par status --json."
    try:
        raw = bounded_local_file(str(Path(path).absolute()), "Installation", 2048, False)
        row = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_json_object)
        fixed = {"kit": "verified", "images": "verified", "compose": "verified",
                 "notChecked": ["mounts", "account", "second-factor", "approvals-active", "source-read"]}
        dynamic = {"schemaVersion", "architecture", "volume", "container", "next", "files"}
        expected_next = {
            ("missing", "not-running"): "initialize-new-trial",
            ("recognized", "not-running"): "resume-existing-trial",
            ("recognized", "running"): "use-active-session",
        }
        if (type(row) is not dict or set(row) != set(fixed) | dynamic
                or type(row["schemaVersion"]) is not int or row["schemaVersion"] != 1
                or row["architecture"] not in ("amd64", "arm64")
                or any(row[key] != value for key, value in fixed.items())
                or expected_next.get((row["volume"], row["container"])) != row["next"]
                or type(row["next"]) is not str
                or type(row["files"]) is not dict or set(row["files"]) != {"key", "approvals", "ca"}
                or any(value not in ("not-supplied", "format-verified") for value in row["files"].values())):
            raise ValueError("invalid installation summary")
        return {key: row[key] for key in ("architecture", "volume", "container", "next")}
    except (OSError, ValueError, RecursionError, TypeError, Refused):
        raise Refused(message) from None


def first_trial_hidden_source(path):
    expected = {"schemaVersion": 1, "mode": "hidden-source-check", "state": "not-visible"}
    try:
        raw = bounded_local_file(str(Path(path).absolute()), "Contrôle", 512, False)
        row = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_json_object)
        if row != expected or type(row["schemaVersion"]) is not int:
            raise ValueError("invalid hidden source summary")
    except (OSError, ValueError, RecursionError, Refused):
        raise Refused("Contrôle : fournis uniquement le JSON de --check-hidden-source.") from None
    return {"state": "not-visible", "cause": "not-confirmed"}


def first_trial_transfer(path):
    message = "Transfert : fournis uniquement le JSON de preflight-private-kit."
    try:
        raw = bounded_local_file(str(Path(path).absolute()), "Transfert", 1024, False)
        row = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_json_object)
        fixed = {"status", "platform", "revision"}
        if (type(row) is not dict or set(row) not in (fixed, fixed | {"next"})
                or row["status"] != "private-kit-preflight-passed"
                or row["platform"] not in ("linux/amd64", "linux/arm64")
                or type(row["revision"]) is not str
                or not re.fullmatch(r"[a-f0-9]{40}", row["revision"])
                or ("next" in row and row["next"] not in (
                    "receive-new", "resume-extracted", "destination-occupied"))):
            raise ValueError("invalid transfer summary")
        return {"platform": row["platform"], "next": row.get("next", "not-checked")}, row["revision"]
    except (OSError, ValueError, RecursionError, TypeError, Refused):
        raise Refused(message) from None


def first_trial_producer(path):
    message = "Fabrication : fournis uniquement le JSON de --check-export."
    try:
        raw = bounded_local_file(str(Path(path).absolute()), "Fabrication", 1024, False)
        row = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_json_object)
        if (type(row) is not dict or set(row) != {"status", "platform", "revision", "built", "exported"}
                or row["status"] != "producer-preflight-only"
                or row["platform"] not in ("linux/amd64", "linux/arm64")
                or type(row["revision"]) is not str
                or not re.fullmatch(r"[a-f0-9]{40}", row["revision"])
                or row["built"] is not False or row["exported"] is not False):
            raise ValueError("invalid producer summary")
        return {"platform": row["platform"], "state": "preflight-only"}, row["revision"]
    except (OSError, ValueError, RecursionError, TypeError, Refused):
        raise Refused(message) from None


def next_first_trial_check(report):
    transfer = report.get("transfer")
    installation = report.get("installation")
    if (transfer and installation
            and transfer["platform"] != "linux/" + installation["architecture"]):
        return "verify-diagnostic-platforms"
    if transfer and transfer["next"] == "destination-occupied":
        return "inspect-transfer-destination"
    if installation:
        return {
            "initialize-new-trial": "verify-first-installation",
            "resume-existing-trial": "verify-existing-installation",
            "use-active-session": "verify-web-first-reads",
        }[installation["next"]]
    if not transfer:
        return "prepare-private-export"
    return {
        "receive-new": "verify-transfer-reception",
        "resume-extracted": "verify-transferred-kit-resume",
        "not-checked": "collect-installation-status",
    }[transfer["next"]]


def review_first_reads(args, root):
    if args.check_local_kit and args.transfer is None:
        raise Refused("Bilan : --check-local-kit requiert le JSON de réception (--transfer).")
    before_reads = args.sonarr is None and args.radarr is None
    if before_reads and args.transfer is None and args.installation is None and args.producer is None:
        raise Refused("Bilan : fournis une synthèse Sonarr/Radarr, de fabrication, de transfert ou d’installation.")
    report = {
        "schemaVersion": 1,
        "mode": "first-read-review",
        "evidence": "supplied-summaries-only",
        "sources": {kind: (first_read_summary(path, kind) if path is not None
                           else {"state": "not-supplied"})
                    for kind, path in (("sonarr", args.sonarr), ("radarr", args.radarr))},
        "notChecked": ["same-installation", "web", "denied-source", "docker-desktop", "external-clients"],
    }
    if before_reads:
        report["stage"] = "before-source-reads"
    elif args.sonarr is None or args.radarr is None:
        report["nextRead"] = "sonarr" if args.sonarr is None else "radarr"
    if args.installation is not None:
        report["installation"] = first_trial_installation(args.installation)
    handoff_mismatch = None
    if args.transfer is not None:
        report["transfer"], transfer_revision = first_trial_transfer(args.transfer)
    if args.producer is not None:
        report["producer"], producer_revision = first_trial_producer(args.producer)
        if args.transfer is not None:
            mismatches = []
            if producer_revision != transfer_revision:
                mismatches.append("revision")
            if report["producer"]["platform"] != report["transfer"]["platform"]:
                mismatches.append("platform")
            report["handoffComparison"] = {
                "state": "mismatch" if mismatches else "matching-metadata-only",
                "mismatches": mismatches,
            }
            if mismatches:
                handoff_mismatch = "verify-producer-and-transfer-metadata"
    if args.check_local_kit:
        try:
            local_revision = verified_revision(root)
        except (OSError, UnicodeError, Refused):
            raise Refused("Bilan : les fichiers du kit local ne correspondent pas à leur manifeste.") from None
        matches_transfer = local_revision == transfer_revision
        report["localKitComparison"] = {
            "files": "match-local-manifest",
            "transferRevision": "matches" if matches_transfer else "mismatch",
        }
        if not matches_transfer and handoff_mismatch is None:
            handoff_mismatch = "verify-local-kit-revision"
    if args.hidden_source is not None:
        report["hiddenSource"] = first_trial_hidden_source(args.hidden_source)
        report["notChecked"].remove("denied-source")
        report["notChecked"].append("hidden-source-cause")
    if handoff_mismatch is not None:
        report.pop("nextRead", None)
        report["nextCheck"] = handoff_mismatch
    elif before_reads:
        report["nextCheck"] = next_first_trial_check(report)
    print(json.dumps(report, sort_keys=True))


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    root = Path(__file__).resolve().parent
    prepare = sys.argv[1:2] == ["prepare-approvals"]
    checking = sys.argv[1:2] == ["check-files"]
    reviewing = sys.argv[1:2] == ["review-first-reads"]
    if reviewing:
        parser.add_argument("--sonarr", help="Synthèse de la première lecture Sonarr.")
        parser.add_argument("--radarr", help="Synthèse de la première lecture Radarr.")
        parser.add_argument("--producer", help="JSON optionnel de --check-export.")
        parser.add_argument("--transfer", help="JSON optionnel de preflight-private-kit.")
        parser.add_argument("--check-local-kit", action="store_true",
                            help="Compare ce kit extrait au JSON de réception, sans Docker.")
        parser.add_argument("--hidden-source", help="JSON optionnel de --check-hidden-source.")
        parser.add_argument("--installation", help="JSON optionnel de status --json.")
    elif checking:
        parser.add_argument("--expect-draft", action="append")
        parser.add_argument("--key")
        parser.add_argument("--approvals")
        parser.add_argument("--ca")
    elif prepare:
        parser.add_argument("--output", required=True)
        parser.add_argument("--count", type=int, choices=range(1, 5), default=2)
    else:
        parser.add_argument("--project", required=True)
        parser.add_argument("step", choices=("check", "status", "check-mounts", "init", "token", "admin", "totp", "rotate-totp", "create-account", "disable-account", "reset-password", "issue-invitation", "cancel-invitation", "issue-password-reset", "cancel-password-reset", "recovery-codes", "accept-invitation", "setup", "read", "mcp"))
        parser.add_argument("--key")
        parser.add_argument("--approvals")
        parser.add_argument("--ca")
        parser.add_argument("--account")
        parser.add_argument("--client")
        parser.add_argument("--callback")
        parser.add_argument("--draft", action="append")
        parser.add_argument("--json", dest="json_status", action="store_true",
                            help="Synthèse sans chemins ni identifiants (status uniquement).")
    try:
        if reviewing:
            review_first_reads(parser.parse_args(sys.argv[2:]), root)
        elif checking:
            check_files(parser.parse_args(sys.argv[2:]), root)
        elif prepare:
            prepare_approvals(parser.parse_args(sys.argv[2:]), root)
        else:
            launch(parser.parse_args(), root)
    except (EOFError, KeyboardInterrupt):
        print("Opération interrompue.", file=sys.stderr)
        return 2
    except Refused as error:
        print(error, file=sys.stderr)
        return 2
    except (OSError, UnicodeError, subprocess.SubprocessError):
        print("Impossible de vérifier le kit, les fichiers ou le moteur Docker local.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
