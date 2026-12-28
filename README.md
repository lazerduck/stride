# Stride

Stride is a personal Garmin Connect dashboard for a home network. It uses the [official Personal API](https://developer.garmin.com/gc-developer-program/personal/personal-api/), runs on ARM64 and AMD64 and keeps your history on storage you control.

## Screens

- **Overview** shows weekly running progress, the latest step goal and a summary of recent activities and sleep. After a morning import the step ring starts on the previous day.
- **Running** separates Garmin-detected running segments from full sessions that include walking, warm-ups and stops. Pick a week or compare two sessions side by side. Pace uses total seconds divided by total kilometres. A segment total does not represent a continuous run.
- **Cycling** sits below the running chart. It summarises rides for the last 28 days, or shows the latest older ride. Open the card for time, distance, climbing, speed, heart rate and the ride log. Individual rides include cadence and power when Garmin supplies them.
- **Steps** shows changing daily targets, streaks, a year of activity and weekday averages.
- **Activities** lets you filter by month and sport, then open session details including heart-rate zones.
- **Recovery** charts overnight HRV, sleep, resting heart rate, stress, Body Battery and available VO₂ max estimates. Missing measurements are left blank.

**Export for GPT** downloads a JSON file and offers a prompt you can copy. By default it includes 90 days of running sessions, or cycling sessions when opened from the cycling view. The optional wider scopes include other sessions or daily measurements. Exact dates and heart rates can be sensitive. Review the file before attaching it to any external service. Stride makes no AI service calls.

**Sync now** starts a fresh import from Garmin Connect. On a phone tap the circular arrows by Export. A status message stays visible during the import and the dashboard refreshes when the new snapshot is ready. Upload the workout from your watch to Garmin Connect first. Reload saved data only rereads the NAS copy.

## How it runs

A daily Kubernetes CronJob exchanges a mounted key for a short-lived token, fetches the first 365 days or reconciles the previous seven days plus today, and writes a filtered JSON snapshot. It catches up after missed runs and retains earlier history. Single-writer atomic replacement keeps the dashboard usable during a failed import. One previous snapshot is retained for recovery. Back up the directory separately.

The manual collector runs in its own pod. The ingress routes only the exact path `/api/sync` to it. A same-origin POST with a custom header triggers a fixed import, and GET returns its status. Simultaneous clicks join the same import and a 60-second interval between starts limits repeated requests. Both collectors use the same file lock on the NAS, which must support advisory locking across NFS clients. Neither needs a Kubernetes API token.

Only the scheduled and manual collectors mount the Garmin Secret. The dashboard mounts the data read-only and the network policy blocks dashboard egress. It serves its own fonts, icons and scripts. The collector discards GPS coordinates, activity names and profile details. It keeps local session times and activity IDs for display and deduplication. Exports omit IDs and clock times.

The deployment assumes a trusted home LAN with NGINX ingress, client source IP preservation, enforced network policies, and a local DNS record for `stride.home.lan`. It serves HTTP with no sign-in. Everyone on the allowed network can read the dashboard, start an import and export the data. Do not forward the ingress from the internet. Use TLS and authentication before sharing over an untrusted network. Protect the storage, backups and Kubernetes administration separately.

## MicroK8s setup

1. Choose an empty, private NAS directory accessible to the nodes over NFS. The example uses a dedicated subdirectory owned by UID and GID 1000 with mode 0700. Use a NAS account and export policy you trust. The template assumes the manual storage class and retains the volume on release.
2. Create the namespace and persistent storage. Substitute your NAS address and adapt the export path in the rendered manifest if needed. Keep local configuration outside Git.

   ```sh
   kubectl config current-context
   kubectl create namespace stride
   sed 's/NAS_SERVER/nas.example.lan/' deploy/storage.yaml | kubectl apply -f -
   ```

3. Create a [Garmin Personal API key](https://connect.garmin.com/app/settings/personalApiToken). Run the following command in a terminal and paste the key at the hidden prompt. It validates the key with Garmin before writing the Secret. No key belongs in Git, a Docker build, Actions or a command argument.

   ```sh
   python3 deploy/set-key.py
   ```

4. Choose a tested [container release](https://github.com/users/lazerduck/packages/container/package/stride). Set `DIGEST` to the full multi-platform manifest digest including `sha256:` and `LAN` to your local IPv4 CIDR. Review the rendered YAML, including namespace and pod selectors in the ingress policy. To set the device label add `--watch "My watch"`.

   ```sh
   python3 deploy/install.py --digest "$DIGEST" --lan "$LAN"
   python3 deploy/install.py --digest "$DIGEST" --lan "$LAN" --apply
   kubectl -n stride create job --from=cronjob/import first-import
   kubectl -n stride logs -f job/first-import --pod-running-timeout=120s
   ```

5. Open `http://stride.home.lan/` on the home network. The next scheduled import runs at 08:15 Europe/London. The dashboard reloads saved data when it becomes visible and every 15 minutes while open. It warns when the last successful import is over 36 hours old. The latest day can be incomplete.

## Maintenance

- **Update** by rerunning the install command with a new verified digest. There is no automatic deployment from GitHub. Keep the previous digest to roll back all three workloads.
- **Rotate** with `python3 deploy/set-key.py` when the key is due to expire or has been shared. Revoke the old key in Garmin after a successful sync with the replacement.
- **Run once** with Sync now, or use the following commands from an administrative shell if the dashboard is unavailable.

  ```sh
  kubectl -n stride get jobs
  kubectl -n stride create job --from=cronjob/import "import-$(date +%s)"
  ```

- **Troubleshoot** with `kubectl -n stride get pods,cronjob,pvc,ingress` and the latest import job log. A 403 at the ingress usually means the client source IP does not match the allowlist. Check the real source and ingress routing before changing the subnet. See the [Personal API FAQ](https://developer.garmin.com/gc-developer-program/personal/personal-faq/) for key lifetime and API limitations.

## Development

Use Python 3.11+ on Linux and a modern browser. There are no runtime Python package dependencies. Use a disposable local data directory outside the checkout. `KEY_FILE` points to a private file containing the Personal API key.

```sh
python3 -m unittest discover -s tests -v
node --check app/app.js
DATA_DIR="$PRIVATE_DIR" KEY_FILE="$PRIVATE_KEY_FILE" python3 app/collector.py
BIND=127.0.0.1 DATA_DIR="$PRIVATE_DIR" python3 app/web.py
```

The `ghcr.io/lazerduck/stride` container starts the read-only server on port 8080. The same image runs the importer with `python -Bu /app/collector.py`, a writable `/data` mount and a read-only `/run/garmin/key` mount. For the on-demand collector, run `python -Bu /app/manual.py` in a separate container with those mounts, route `/api/sync` to it on the same origin and set `MANUAL_SYNC=1` on the web container. See [bundled licences](app/LICENSES.txt) for Manrope, Space Grotesk and Lucide.
