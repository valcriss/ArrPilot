import importlib.util
from pathlib import Path
import subprocess
import tempfile
import unittest

SPEC = importlib.util.spec_from_file_location(
    "runtime_resource_snapshot", Path(__file__).with_name("runtime-resource-snapshot.py")
)
RESOURCE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(RESOURCE)
PROJECT = "arrpilot-essai-fixture"
IMAGE = "sha256:" + "a" * 64
CONTAINER = PROJECT + "-private-web"
MODEL = "|".join(("/" + CONTAINER, IMAGE, PROJECT, "10001:10001", "host", "", "true", "false", "true", "536870912", "536870912", "2000000000"))


class RuntimeResourceSnapshot(unittest.TestCase):
    def test_exact_identity_and_only_numeric_counters(self):
        calls = []

        def run(args):
            calls.append(args)
            if args[1] == "inspect":
                return MODEL
            return "cgroupVersion=2\ncgroupCurrentBytes=300000000\ncgroupPeakBytes=360000000\ncgroupLimitBytes=536870912\ncgroupCpuQuotaUs=200000\ncgroupCpuPeriodUs=100000\ncgroupOomKills=0\nnodeRssKiB=170000\nnodePeakKiB=210000\nprivate=do-not-output"

        result = RESOURCE.snapshot(PROJECT, IMAGE, "mcp", run)
        self.assertEqual(result["state"], "observed")
        self.assertEqual(result["dockerMemoryBytes"], 536870912)
        self.assertEqual(result["dockerNanoCpus"], 2000000000)
        self.assertEqual(result["cgroupLimitBytes"], 536870912)
        self.assertEqual(result["cgroupOomKills"], 0)
        self.assertEqual(result["nodePeakKiB"], 210000)
        self.assertNotIn("private", result)
        self.assertEqual(calls[0][:3], ["docker", "inspect", "--format"])
        self.assertEqual(calls[0][-1], CONTAINER)
        self.assertEqual(calls[1][:4], ["docker", "exec", CONTAINER, "sh"])

    def test_nonfixture_and_mismatch_never_exec(self):
        calls = []

        def run(args):
            calls.append(args)
            return MODEL.replace("|host|", "|bridge|")

        self.assertEqual(RESOURCE.snapshot("prod", IMAGE, "mcp", run)["reason"], "invalid-fixture-identity")
        self.assertEqual(calls, [])
        self.assertEqual(RESOURCE.snapshot(PROJECT, IMAGE, "mcp", run)["reason"], "fixture-identity-mismatch")
        self.assertEqual(len(calls), 1)
        self.assertEqual(calls[0][1], "inspect")

    def test_host_or_shared_pid_namespace_never_exec(self):
        for pid_mode in ("host", "container:other"):
            calls = []
            def run(args):
                calls.append(args)
                return MODEL.replace("|host||", "|host|" + pid_mode + "|")
            result = RESOURCE.snapshot(PROJECT, IMAGE, "mcp", run)
            self.assertEqual(result["reason"], "fixture-identity-mismatch")
            self.assertEqual(len(calls), 1)

    def test_missing_and_unlimited_counters_are_not_zero(self):
        parsed = RESOURCE.parse_counters("cgroupVersion=1\ncgroupLimitBytes=9223372036854771712\ncgroupCpuQuotaUs=-1\ncgroupCurrentBytes=1234\nnodePeakKiB=bad\ncgroupCurrentBytes=9999")
        self.assertIsNone(parsed["cgroupLimitBytes"])
        self.assertIsNone(parsed["cgroupCpuQuotaUs"])
        self.assertIsNone(parsed["cgroupCurrentBytes"])
        self.assertIsNone(parsed["nodePeakKiB"])
        self.assertIsNone(RESOURCE.parse_counters("cgroupVersion=9\ncgroupPeakBytes=100")["cgroupPeakBytes"])
        self.assertIsNone(RESOURCE.parse_counters("cgroupVersion=2\ncgroupLimitBytes=max")["cgroupLimitBytes"])

    def test_embedded_shell_reads_only_rooted_cgroup_and_exact_node_child(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            proc = root / "proc"
            cg = root / "cgroup"

            def write(base, relative, value):
                path = base / relative
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(value, encoding="ascii")

            write(proc, "1/cgroup", "0::/\n")
            write(proc, "42/comm", "MainThread\n")
            write(proc, "42/status", "PPid:\t1\nUid:\t10001\t10001\t10001\t10001\nVmRSS:\t160000 kB\nVmHWM:\t210000 kB\n")
            (proc / "42/exe").symlink_to("/usr/local/bin/node")
            write(proc, "43/status", "PPid:\t1\nUid:\t10001\t10001\t10001\t10001\nVmHWM:\t999999 kB\n")
            (proc / "43/exe").symlink_to("/bin/sh")
            write(proc, "44/status", "PPid:\t2\nUid:\t10001\t10001\t10001\t10001\nVmHWM:\t999999 kB\n")
            (proc / "44/exe").symlink_to("/usr/local/bin/node")
            write(cg, "cgroup.controllers", "cpu memory\n")
            write(cg, "memory.current", "1000\n")
            write(cg, "memory.peak", "1500\n")
            write(cg, "memory.max", "536870912\n")
            write(cg, "memory.events", "oom 0\noom_kill 0\n")
            write(cg, "cpu.max", "200000 100000\n")

            def read():
                raw = subprocess.check_output(
                    ["sh", "-c", RESOURCE.COUNTERS, "sh", str(proc), str(cg)], text=True
                )
                return RESOURCE.parse_counters(raw)

            observed = read()
            self.assertEqual(observed["cgroupVersion"], 2)
            self.assertEqual(observed["cgroupPeakBytes"], 1500)
            self.assertEqual(observed["cgroupLimitBytes"], 536870912)
            self.assertEqual(observed["cgroupOomKills"], 0)
            self.assertEqual(observed["cgroupCpuQuotaUs"], 200000)
            self.assertEqual(observed["nodePeakKiB"], 210000)
            # A hidden executable of a candidate with matching parent and UID
            # cannot establish that the main Node child is unique.
            (proc / "43/exe").unlink()
            self.assertIsNone(read()["nodePeakKiB"])
            (proc / "43/exe").symlink_to("/bin/sh")
            # If namespace root is not the container root, broader counters
            # remain unknown; a different process topology is not guessed.
            write(proc, "1/cgroup", "0::/docker/other\n")
            (proc / "43/exe").unlink()
            (proc / "43/exe").symlink_to("/usr/local/bin/node")
            refused = read()
            self.assertIsNone(refused["cgroupPeakBytes"])
            self.assertIsNone(refused["nodePeakKiB"])

    def test_embedded_shell_v1_unlimited_and_missing_peak(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            proc = root / "proc"
            cg = root / "cgroup"
            (proc / "1").mkdir(parents=True)
            (proc / "1/cgroup").write_text("1:memory:/\n2:cpu:/\n")
            (cg / "memory").mkdir(parents=True)
            (cg / "memory/memory.usage_in_bytes").write_text("1234\n")
            (cg / "memory/memory.limit_in_bytes").write_text("9223372036854771712\n")
            (cg / "cpu").mkdir()
            (cg / "cpu/cpu.cfs_quota_us").write_text("-1\n")
            (cg / "cpu/cpu.cfs_period_us").write_text("100000\n")
            raw = subprocess.check_output(
                ["sh", "-c", RESOURCE.COUNTERS, "sh", str(proc), str(cg)], text=True
            )
            result = RESOURCE.parse_counters(raw)
            self.assertEqual(result["cgroupVersion"], 1)
            self.assertEqual(result["cgroupCurrentBytes"], 1234)
            self.assertIsNone(result["cgroupLimitBytes"])
            self.assertIsNone(result["cgroupPeakBytes"])
            self.assertIsNone(result["cgroupCpuQuotaUs"])
            self.assertIsNone(result["nodePeakKiB"])

    def test_read_failure_returns_no_details(self):
        def run(args):
            if args[1] == "inspect":
                return MODEL
            raise subprocess.TimeoutExpired(args, 10)
        result = RESOURCE.snapshot(PROJECT, IMAGE, "web", run)
        self.assertEqual(result["state"], "unavailable")
        self.assertEqual(result["reason"], "counter-read-unavailable")
        self.assertIsNone(result["nodeRssKiB"])
