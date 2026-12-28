"""Render a LAN-only deployment with a fixed release. No credentials in rendered YAML."""
import argparse
import ipaddress
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]


def render(digest, lan, watch):
    if not re.fullmatch(r'sha256:[a-f0-9]{64}', digest):
        raise ValueError('Expected a SHA-256 manifest digest')
    network = ipaddress.ip_network(lan)
    if not any(network.version == 4 and network.subnet_of(ipaddress.ip_network(block))
               for block in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')):
        raise ValueError('Use a home LAN IPv4 subnet in RFC 1918 space')
    if not re.fullmatch(r'[A-Za-z0-9 +.-]{1,50}', watch):
        raise ValueError('Use a plain watch label')
    output = subprocess.check_output(['kubectl', 'kustomize', '.'], cwd=ROOT, text=True)
    image = 'ghcr.io/lazerduck/stride'
    if (output.count(image + ':latest') != 3 or output.count('127.0.0.1/32') != 1
            or output.count('value: Garmin Connect') != 1):
        raise RuntimeError('Unexpected Kustomize output. Check the manifests.')
    return (output.replace(image + ':latest', image + '@' + digest)
            .replace('127.0.0.1/32', str(network))
            .replace('value: Garmin Connect', 'value: "' + watch + '"'))


if __name__ == '__main__':
    args = argparse.ArgumentParser()
    args.add_argument('--digest', required=True)
    args.add_argument('--lan', required=True)
    args.add_argument('--watch', default='Garmin Connect')
    args.add_argument('--apply', action='store_true', help='Apply to the active kubectl context')
    opts = args.parse_args()
    manifest = render(opts.digest, opts.lan, opts.watch)
    if opts.apply:
        subprocess.run(['kubectl', 'apply', '-f', '-'], text=True, input=manifest, check=True)
        for name in ('stride-manual', 'stride'):
            subprocess.run(['kubectl', '-n', 'stride', 'rollout', 'status', 'deployment/' + name,
                            '--timeout=180s'], check=True)
    else:
        sys.stdout.write(manifest)
