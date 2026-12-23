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

class FinalReceiptTests(unittest.TestCase):
    def setUp(self):
        import os
        import textwrap
        self.env=os.environ.copy()
        self.workflow=(ROOT/".github/workflows/candidate.yml").read_text()
        final=self.workflow.split("\n  verified:\n",1)[1]
        # Exercise the actual final job's shell body, not a local reimplementation.
        block=final.split("        run: |\n",1)[1].split("\n      - uses:",1)[0]
        self.script=textwrap.dedent(block)
        self.note={"schema":1,"revision":REV,"runId":RUN,"publicationAttempt":"1",
                   "tag":f"sha-{REV}-run-{RUN}","runtimeDigest":A,"initializerDigest":B,
                   "status":"candidate-published-verification-pending","releaseReady":False}
    def execute(self,root,note,attempt="1",publication="1"):
        import subprocess
        published=root/"published"
        published.mkdir(exist_ok=True)
        (published/"candidate.json").write_text(json.dumps(note))
        return subprocess.run(["bash","-c",self.script],cwd=ROOT,
                              env={**self.env,"RUNNER_TEMP":str(root),
                                   "REVISION":REV,"GITHUB_RUN_ID":RUN,
                                   "RUNTIME_DIGEST":A,"INIT_DIGEST":B,
                                   "GITHUB_RUN_ATTEMPT":attempt,"PUBLICATION_ATTEMPT":publication},
                              capture_output=True,text=True,timeout=10)
    def test_selected_artifact_is_bound_to_publisher_and_flat(self):
        final=self.workflow.split("\n  verified:\n",1)[1]
        self.assertIn("name: candidate-publication-${{ needs.publish.outputs.publication_attempt }}",final)
        self.assertNotIn("pattern: ",final)
        self.assertIn("digest-mismatch: error",final)
        self.assertIn("needs: [verify, publish, attest, pull]",final)
        self.assertIn("publication_attempt: ${{ steps.publish.outputs.publication_attempt }}",self.workflow)
        # Standard first attempt and a retry of only the final job use the
        # exact same successful publisher receipt, never search arbitrary directories.
        for attempt in ("1","2"):
            with self.subTest(attempt=attempt), tempfile.TemporaryDirectory() as path:
                root=Path(path)
                result=self.execute(root,self.note,attempt)
                self.assertEqual(result.returncode,0,result.stderr)
                verified=json.loads((root/"candidate-verified.json").read_text())
                self.assertEqual(verified["publicationAttempt"],"1")
                self.assertEqual(verified["status"],"isolated-candidate-verified")
                self.assertEqual(verified["verified"],{
                    "nativePlatforms":["linux/amd64","linux/arm64"],"anonymousPull":True,
                    "attestations":True,"isolatedCompose":True,"publicIngress":False,
                    "userLogin":False,"productionReady":False})
                self.assertFalse(verified["releaseReady"])
    def test_wrong_receipt_cannot_be_promoted(self):
        for updates in ({"publicationAttempt":"2"},{"revision":"d"*40},{"runId":"43"},
                        {"schema":2},{"tag":"latest"},{"runtimeDigest":B},{"initializerDigest":A},
                        {"releaseReady":True},{"status":"isolated-candidate-verified"}):
            with self.subTest(updates=updates), tempfile.TemporaryDirectory() as path:
                root=Path(path)
                result=self.execute(root,{**self.note,**updates},attempt="2")
                self.assertNotEqual(result.returncode,0)
                self.assertFalse((root/"candidate-verified.json").exists())
        for publication in ("","0","02","2","1+1"):
            with self.subTest(publication=publication), tempfile.TemporaryDirectory() as path:
                root=Path(path)
                result=self.execute(root,{**self.note,"publicationAttempt":publication},
                                    attempt="1",publication=publication)
                self.assertNotEqual(result.returncode,0)
                self.assertFalse((root/"candidate-verified.json").exists())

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
        sleeper=bin_dir/"sleep"
        sleeper.write_text('#!/bin/sh\nprintf "%s\\n" "$1" >> "$CANDIDATE_FAKE_SLEEP"\n')
        sleeper.chmod(0o700)
        self.env={**os.environ,"CANDIDATE_FAKE_SLEEP":str(self.root/"sleep.log"),"PATH":str(bin_dir)+":"+os.environ["PATH"],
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
        self.assertEqual(note["publicationAttempt"],"1")
        self.assertFalse(note["releaseReady"])
        # A publisher retry may reuse native attempt 1 but must stamp its own attempt.
        self.env["GITHUB_RUN_ATTEMPT"]="2"
        result=self.run_publish("resume")
        self.assertEqual(result.returncode,0,result.stderr)
        resumed=json.loads((self.root/"resume/candidate.json").read_text())
        self.assertEqual(resumed["publicationAttempt"],"2")
        self.assertEqual(resumed["tested"]["amd64"]["runAttempt"],"1")
        self.assertEqual(resumed["runtimeDigest"],note["runtimeDigest"])
        self.assertEqual(resumed["initializerDigest"],note["initializerDigest"])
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
    def test_retry_only_unknown_blob_and_keep_exact_images(self):
        state=json.loads(self.state.read_text())
        ref="ghcr.io/valcriss/arrpilot-candidate:sha-"+self.rev+"-run-"+RUN+"-amd64"
        init="ghcr.io/valcriss/arrpilot-initializer-candidate:sha-"+self.rev+"-run-"+RUN+"-amd64"
        state["pushFailures"]={ref:["unknown blob","unknown blob"],init:["committed unknown blob"]}
        self.state.write_text(json.dumps(state))
        result=self.run_publish("out")
        self.assertEqual(result.returncode,0,result.stderr)
        state=json.loads(self.state.read_text())
        self.assertEqual(state["pushAttempts"].count(ref),3)
        self.assertEqual(state["pushAttempts"].count(init),1)
        self.assertEqual(len(state["pushes"]),4)
        self.assertEqual(len(state["indexes"]),2)
        self.assertEqual((self.root/"sleep.log").read_text().splitlines(),["2","4"])
        self.assertFalse(json.loads((self.root/"out/candidate.json").read_text())["releaseReady"])
    def test_retry_budget_and_other_errors_fail_closed(self):
        ref="ghcr.io/valcriss/arrpilot-candidate:sha-"+self.rev+"-run-"+RUN+"-amd64"
        original=json.loads(self.state.read_text())
        for errors,count in ((["unknown blob"]*5,4),(["denied"],1),(["unknown blob\nunauthorized"],1)):
            with self.subTest(errors=errors):
                state=copy.deepcopy(original)
                state["pushFailures"]={ref:errors}
                self.state.write_text(json.dumps(state))
                name="failed-"+str(count)+"-"+str(len(errors[0]))
                result=self.run_publish(name)
                self.assertNotEqual(result.returncode,0)
                self.assertFalse((self.root/name/"candidate.json").exists())
                state=json.loads(self.state.read_text())
                self.assertEqual(state["pushAttempts"],[ref]*count)
                self.assertEqual(state["pushes"],[])
                self.assertEqual(state["indexes"],[])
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
