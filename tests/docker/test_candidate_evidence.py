import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[2]
def module(name,path):
    spec=importlib.util.spec_from_file_location(name,ROOT/path)
    m=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m

evidence=module("candidate_evidence","docker/recette/candidate-evidence.py")
compose=module("candidate_compose","docker/recette/verify-compose.py")
A="sha256:"+"a"*64
B="sha256:"+"b"*64
REV="c"*40
RUN="42"

class EvidenceTests(unittest.TestCase):
    def make(self,root,arch="amd64",attempt="1"):
        p=root/f"candidate-{arch}-{attempt}"
        p.mkdir()
        for name in evidence.FILES:
            (p/name).write_bytes((name+arch).encode())
        checksums="".join(f"{evidence.digest_file(p/name)}  {name}\n" for name in sorted(evidence.FILES))
        (p/"SHA256SUMS").write_text(checksums)
        note={"schema":1,"revision":REV,"architecture":arch,"runId":RUN,"runAttempt":attempt,
              "runtimeConfig":A,"initializerConfig":B,"checksumsSha256":hashlib.sha256(checksums.encode()).hexdigest(),
              "tests":"native-smoke-and-isolated-compose","scan":"high-critical-clear","releaseReady":False}
        (p/"evidence.json").write_text(json.dumps(note))
        return p,note
    def test_select_latest_complete_attempt(self):
        with tempfile.TemporaryDirectory() as path:
            root=Path(path)
            a,_=self.make(root,attempt="1")
            b,n=self.make(root,attempt="2")
            self.assertEqual(evidence.choose(root,REV,RUN,"2","amd64"),(n,b))
            self.assertNotEqual(a,b)
            (b/"images.tar.gz").write_bytes(b"changed")
            with self.assertRaises(ValueError):
                evidence.choose(root,REV,RUN,"2","amd64")
    def test_wrong_revision_run_attempt_platform_and_scan_refused(self):
        with tempfile.TemporaryDirectory() as path:
            root=Path(path)
            p,n=self.make(root)
            for updates in ({"revision":"d"*40},{"runId":"43"},{"runAttempt":"2"},{"architecture":"arm64"},
                            {"scan":"ignored"},{"releaseReady":True},{"runtimeConfig":B}):
                (p/"evidence.json").write_text(json.dumps({**n,**updates}))
                with self.subTest(updates=updates),self.assertRaises(ValueError):
                    evidence.choose(root,REV,RUN,"1","amd64")
            (p/"evidence.json").write_text(json.dumps(n))
            (p/"extra").write_text("extra")
            with self.assertRaises(ValueError):
                evidence.choose(root,REV,RUN,"1","amd64")
    def test_manifest_config_and_index_exactness(self):
        single={"schemaVersion":2,"mediaType":"application/vnd.oci.image.manifest.v1+json",
                "config":{"digest":A},"layers":[{"digest":B}]}
        evidence.manifest(single,A)
        with self.assertRaises(ValueError):evidence.manifest(single,B)
        rows=[{"digest":digest,"mediaType":"application/vnd.oci.image.manifest.v1+json",
               "platform":{"os":"linux","architecture":arch},"size":123}
              for arch,digest in (("amd64",A),("arm64",B))]
        index={"schemaVersion":2,"mediaType":"application/vnd.oci.image.index.v1+json","manifests":rows}
        evidence.index(index,A,B)
        for variant in ([],rows+rows[:1],[rows[0],rows[0]],[rows[1],{**rows[0],"digest":B}]):
            with self.subTest(variant=variant),self.assertRaises(ValueError):
                evidence.index({**index,"manifests":variant},A,B)

class ComposeTests(unittest.TestCase):
    def fixture(self):
        common={"network_mode":"none","pull_policy":"always","user":"10001:10001","init":True,
                "read_only":True,"cap_drop":["ALL"],"security_opt":["no-new-privileges:true"],
                "tmpfs":["/tmp:rw,noexec,nosuid,nodev,size=64m"],"stop_grace_period":"1m0s",
                "logging":{"driver":"json-file","options":{"max-size":"10m","max-file":"5"}},
                "volumes":[{"type":"volume","source":"installation-data","target":"/var/lib/arrpilot"}]}
        return {"name":"arrpilot-recette","volumes":{"installation-data":{"name":"arrpilot-recette_installation-data"}},
                "services":{"first-run":{**common,"image":compose.REPOSITORIES["first-run"]+"@"+B,"restart":"no"},
                            "server":{**common,"image":compose.REPOSITORIES["server"]+"@"+A,"restart":"unless-stopped",
                                      "environment":{"ARRPILOT_DATABASE_FILE":"/var/lib/arrpilot/data/arrpilot.sqlite","ARRPILOT_PORT":"8080"},
                                      "depends_on":{"first-run":{"condition":"service_completed_successfully","required":True}},
                                      "healthcheck":{"test":["CMD","node","/app/docker/local-healthcheck.mjs"]}}}}
    def test_only_exact_candidate(self):
        original=self.fixture()
        self.assertEqual(compose.validate(original,A,B)["network"],"none")
        for update in ({"network_mode":"host"},{"ports":["0.0.0.0:8080:8080"]},{"privileged":True},
                       {"image":compose.REPOSITORIES["server"]+":latest"},{"command":["sh"]},{"read_only":False},
                       {"environment":{"ARRPILOT_API_KEY":"fixture-secret"}},{"depends_on":{}},{"volumes":[]}):
            modified=copy.deepcopy(original);modified["services"]["server"].update(update)
            with self.subTest(update=update),self.assertRaises(ValueError):compose.validate(modified,A,B)
        with self.assertRaises(ValueError):compose.validate(original,A,A)
        modified=copy.deepcopy(original);modified["volumes"]["installation-data"]["external"]=True
        with self.assertRaises(ValueError):compose.validate(modified,A,B)
class HostToolchainTests(unittest.TestCase):
    def test_incorrect_pnpm_stops_before_build_and_artifacts(self):
        import os
        import platform
        import shlex
        import shutil
        import subprocess
        arch={"x86_64":"amd64","aarch64":"arm64"}.get(platform.machine())
        if arch is None:
            self.skipTest("candidate producer supports native AMD64 and ARM64")
        revision=subprocess.check_output(["git","rev-parse","HEAD"],cwd=ROOT,text=True).strip()
        with tempfile.TemporaryDirectory() as path:
            root=Path(path)
            # Keep the Node version deterministic so we actually exercise the pnpm mismatch.
            node=root/"node"
            actual_node=shutil.which("node")
            self.assertIsNotNone(actual_node)
            node.write_text("#!/bin/sh\nif [ \"$1\" = --version ]; then echo v"+(ROOT/".node-version").read_text().strip()+"; else exec "+shlex.quote(actual_node)+" \"$@\"; fi\n")
            node.chmod(0o700)
            fake=root/"pnpm"
            fake.write_text("#!/bin/sh\necho 0.0.0\n")
            fake.chmod(0o700)
            output=root/"candidate"
            result=subprocess.run(["bash","docker/recette/build-candidate.sh",revision,arch,str(output)],
                                  cwd=ROOT,env={**os.environ,"PATH":str(root)+":"+os.environ["PATH"]},
                                  capture_output=True,text=True,timeout=10)
            self.assertNotEqual(result.returncode,0)
            self.assertIn("does not match the repository pins",result.stderr)
            self.assertFalse(output.exists())

class ScanPairTests(unittest.TestCase):
    def test_both_images_scanned_and_no_sbom_when_either_blocks(self):
        import os
        import subprocess
        for fail in ("runtime", "initializer", ""):
            with self.subTest(fail=fail), tempfile.TemporaryDirectory() as path:
                root=Path(path)
                fake=root/"trivy"
                fake.write_text(
                    '#!/bin/sh\nset -eu\n'
                    'case " $* " in *" --format json "*)\n'
                    ' case " $* " in *" --image-src docker --scanners vuln,secret --severity HIGH,CRITICAL --exit-code 1 "*) ;; *) exit 88;; esac;;\n'
                    'esac\n'
                    'format= output= image=\n'
                    'while [ "$#" -gt 0 ]; do\n'
                    ' case "$1" in --format) format=$2; shift;; --output) output=$2; shift;; esac\n'
                    ' image=$1; shift\n'
                    'done\n'
                    'printf "%s:%s\\n" "$image" "$format" >> "$SCAN_LOG"\n'
                    'printf "{}" > "$output"\n'
                    'if [ "$format" = json ] && [ "$image" = "$BLOCKED" ]; then exit 1; fi\n'
                )
                fake.chmod(0o700)
                log=root/"log"
                result=subprocess.run(
                    ["bash", "docker/recette/scan-candidate-pair.sh", str(fake), path,
                     "runtime", "initializer"], cwd=ROOT, timeout=10,
                    env={**os.environ,"SCAN_LOG":str(log),"BLOCKED":fail},
                    capture_output=True,text=True)
                self.assertEqual(result.returncode,1 if fail else 0,result.stderr)
                expected=["runtime:json","initializer:json"]
                if not fail:
                    expected+=["runtime:spdx-json","initializer:spdx-json"]
                self.assertEqual(log.read_text().splitlines(),expected)
                for role in ("runtime","initializer"):
                    self.assertTrue((root/f"{role}-scan.json").is_file())
                    self.assertEqual((root/f"{role}-sbom.spdx.json").exists(),not fail)

class PublicationTests(unittest.TestCase):
    def setUp(self):
        import gzip
        import os
        import subprocess
        self.subprocess=subprocess
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root=Path(self.tmp.name)
        self.artifacts=self.root/"artifacts"
        self.artifacts.mkdir()
        self.rev=subprocess.check_output(["git","rev-parse","HEAD"],cwd=ROOT,text=True).strip()
        self.state=self.root/"state.json"
        state={"local":{},"remote":{},"platforms":{},"pushes":[],"indexes":[]}
        for arch in evidence.ARCH:
            directory,note=EvidenceTests().make(self.artifacts,arch)
            note["revision"]=self.rev
            for role,config in (("runtime","runtimeConfig"),("initializer","initializerConfig")):
                ident="sha256:"+hashlib.sha256((role+arch).encode()).hexdigest()
                note[config]=ident
                suffix="runtime" if role=="runtime" else "init"
                state["local"][f"arrpilot-local:candidate-{suffix}-{arch}"]={
                    "Id":ident,"Os":"linux","Architecture":arch,
                    "Config":{"User":"10001:10001","Labels":{"org.opencontainers.image.revision":self.rev,
                    "org.opencontainers.image.source":"https://github.com/valcriss/ArrPilot",
                    "org.arrpilot.kit.role":"server" if role=="runtime" else "initializer"}}}
            (directory/"images.tar.gz").write_bytes(gzip.compress(b"fictional Docker save"))
            checksums="".join(f"{evidence.digest_file(directory/name)}  {name}\n" for name in sorted(evidence.FILES))
            (directory/"SHA256SUMS").write_text(checksums)
            note["checksumsSha256"]=hashlib.sha256(checksums.encode()).hexdigest()
            (directory/"evidence.json").write_text(json.dumps(note))
        self.state.write_text(json.dumps(state))
        bin_dir=self.root/"bin"
        bin_dir.mkdir()
        fake=bin_dir/"docker"
        # Explicit fixture command; no real Docker or network access.
        fake.write_text("#!/bin/sh\nexec python3 "+str(ROOT/"tests/docker/fake-candidate-registry.py")+' "$@"\n')
        fake.chmod(0o700)
        self.env={**os.environ,"PATH":str(bin_dir)+":"+os.environ["PATH"],
                  "GITHUB_RUN_ID":RUN,"GITHUB_RUN_ATTEMPT":"1","CANDIDATE_FAKE_STATE":str(self.state)}
    def run_publish(self,name):
        return self.subprocess.run(["bash","docker/recette/publish-candidate.sh",self.rev,
                                   str(self.artifacts),str(self.root/name)],cwd=ROOT,env=self.env,
                                   capture_output=True,text=True,timeout=60)
    def test_exact_images_and_resume_without_overwrite(self):
        result=self.run_publish("out")
        self.assertEqual(result.returncode,0,result.stderr)
        state=json.loads(self.state.read_text())
        self.assertEqual(len(state["pushes"]),4)
        self.assertEqual(len(state["indexes"]),2)
        self.assertTrue(all(":sha-"+self.rev+"-run-"+RUN in ref for ref in state["pushes"]+state["indexes"]))
        note=json.loads((self.root/"out/candidate.json").read_text())
        self.assertEqual(note["status"],"candidate-published-verification-pending")
        self.assertFalse(note["releaseReady"])
        result=self.run_publish("resume")
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertEqual(json.loads(self.state.read_text())["pushes"],state["pushes"])
        self.assertEqual(json.loads(self.state.read_text())["indexes"],state["indexes"])
    def test_no_write_when_either_native_archive_invalid(self):
        (self.artifacts/"candidate-arm64-1/images.tar.gz").write_bytes(b"changed")
        self.assertNotEqual(self.run_publish("out").returncode,0)
        self.assertEqual(json.loads(self.state.read_text())["pushes"],[])
    def test_no_write_when_registry_lookup_is_unauthorized(self):
        state=json.loads(self.state.read_text())
        state["lookupUnauthenticated"]=True
        self.state.write_text(json.dumps(state))
        self.assertNotEqual(self.run_publish("out").returncode,0)
        self.assertEqual(json.loads(self.state.read_text())["pushes"],[])
    def test_existing_mismatched_tag_is_not_overwritten(self):
        state=json.loads(self.state.read_text())
        ref="ghcr.io/valcriss/arrpilot-candidate:sha-"+self.rev+"-run-"+RUN+"-amd64"
        state["remote"][ref]={"schemaVersion":2,"mediaType":"application/vnd.oci.image.manifest.v1+json",
                              "config":{"digest":A},"layers":[{"digest":B}]}
        self.state.write_text(json.dumps(state))
        self.assertNotEqual(self.run_publish("out").returncode,0)
        self.assertEqual(json.loads(self.state.read_text())["pushes"],[])


if __name__=="__main__":
    unittest.main()
