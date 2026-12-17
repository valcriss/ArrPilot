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


def launch(args, root):
    architecture = ARCHITECTURES.get(platform.machine())
    if sys.platform != "linux" or architecture is None:
        raise Refused("Ce lanceur est réservé à Docker Engine sur Linux AMD64 ou ARM64.")
    if not re.fullmatch(r"arrpilot-essai-[a-z0-9][a-z0-9-]{0,28}", args.project):
        raise Refused("Choisis un nouveau projet nommé arrpilot-essai- suivi d’un identifiant.")
    revision = verified_revision(root)
    config, runtime, initializer = selected_images(root)
    if args.step in ("totp", "setup", "read", "mcp") and not args.key:
        raise Refused("Indique le fichier privé de la clé avec --key.")
    if args.step in ("read", "mcp") and not args.approvals:
        raise Refused("Indique le fichier privé d’approbation avec --approvals.")
    if (args.key and args.step not in ("totp", "setup", "read", "mcp")) or (
        (args.approvals or args.ca) and args.step not in ("read", "mcp")
    ):
        raise Refused("Ces fichiers ne sont pas utilisés par cette étape.")
    mounts = []
    for source, target, var, private in (
        (args.key, "/run/arrpilot-key", "ARRPILOT_ENCRYPTION_KEY_FILE", True),
        (args.approvals, "/run/arrpilot-approvals.json", "ARRPILOT_PRIVATE_ARR_APPROVAL_FILE", True),
        (args.ca, "/run/arrpilot-source-ca.pem", "NODE_EXTRA_CA_CERTS", False),
    ):
        if source:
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

    project = args.project
    volume = project + "_installation-data"
    state_hint = "État du projet Docker illisible : vérifie l’accès aux conteneurs et volumes du moteur local."
    containers = inspect(state_hint, "ps", "-aq" if args.step == "init" else "-q",
                         "--filter", f"label=com.docker.compose.project={project}")
    found = inspect(state_hint, "volume", "ls", "--filter", f"name=^{volume}$", "--format", "{{.Name}}")
    if containers:
        raise Refused("Arrête les conteneurs du projet avant de poursuivre.")
    if args.step == "init" and found:
        raise Refused("Ce volume existe déjà : choisis un nouveau nom pour l’initialisation.")
    if found or args.step not in ("check", "init"):
        if found != volume or inspect(
            state_hint, "volume", "inspect", "--format",
            '{{.Driver}} {{index .Labels "com.docker.compose.project"}} {{index .Labels "com.docker.compose.volume"}} {{json .Options}}',
            volume,
        ) not in (f"local {project} installation-data null", f"local {project} installation-data {{}}"):
            raise Refused("Le volume d’essai attendu n’est pas reconnu. Initialise d’abord un projet neuf.")

    base = ["docker", "compose", "--project-directory", str(root), "--project-name", project,
            "--env-file", str(config), "-f", str(root / "docker-compose.yml"),
            "-f", str(root / "private-read.compose.yaml")]
    if args.step == "check":
        inspect("Configuration Compose refusée : vérifie les fichiers du kit et les valeurs de .env.",
                *base[1:], "--profile", "maintenance", "--profile", "operator",
                "--profile", "private-web", "config", "--quiet")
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


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    root = Path(__file__).resolve().parent
    prepare = sys.argv[1:2] == ["prepare-approvals"]
    if prepare:
        parser.add_argument("--output", required=True)
        parser.add_argument("--count", type=int, choices=range(1, 5), default=2)
    else:
        parser.add_argument("--project", required=True)
        parser.add_argument("step", choices=("check", "init", "token", "admin", "totp", "setup", "read", "mcp"))
        parser.add_argument("--key")
        parser.add_argument("--approvals")
        parser.add_argument("--ca")
        parser.add_argument("--account")
        parser.add_argument("--client")
        parser.add_argument("--callback")
        parser.add_argument("--draft", action="append")
    try:
        if prepare:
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
