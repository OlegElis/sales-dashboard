"""Start only the demo Firebase emulators. Never deploys or uses a live project."""
import os
import shutil
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parent.parent
cli = root / "out/firebase-tools/node_modules/firebase-tools/lib/bin/firebase.js"
node = shutil.which("node") or "/opt/homebrew/bin/node"
env = dict(os.environ)
java = list((root / "out/firebase-java").glob("*/Contents/Home/bin/java"))
if java:
    env["JAVA_HOME"] = str(java[0].parent.parent)
    env["PATH"] = str(java[0].parent) + os.pathsep + env.get("PATH", "")
env["FIREBASE_EMULATORS_PATH"] = str(root / "out/firebase-emulators")
raise SystemExit(subprocess.call([node, str(cli), "emulators:start", "--only", "auth,database",
    "--project", "demo-pulse-private", "--config", str(root / "firebase.json")], cwd=root, env=env))
