"""Set or rotate the collector credential without putting it in argv or a manifest on disk."""
import base64
import getpass
import json
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.collector import Client, ImportFailure

if __name__ == '__main__':
    if not sys.stdin.isatty():
        sys.exit('Run from an interactive terminal.')
    context = subprocess.check_output(['kubectl', 'config', 'current-context'], text=True).strip()
    key = getpass.getpass(f'Garmin Personal API key for {context} / stride (hidden): ').strip()
    if not key or any(c.isspace() for c in key):
        sys.exit('No valid key entered.')
    try:
        Client(key)
    except (ImportFailure, ValueError, OSError):
        sys.exit('Garmin token exchange failed. No changes made.')
    body = {'apiVersion': 'v1', 'kind': 'Secret', 'metadata': {'name': 'garmin-api', 'namespace': 'stride'},
            'type': 'Opaque', 'data': {'key': base64.b64encode(key.encode()).decode()}}
    result = subprocess.run(['kubectl', 'apply', '--server-side', '--field-manager=stride-key',
                             '--force-conflicts', '-f', '-'], input=json.dumps(body), text=True,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if result.returncode:
        sys.exit('Could not update Secret. Check kubectl access and the stride namespace.')
    print('Key validated and stored. The next import will use it.')
