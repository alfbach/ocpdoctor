# Red Hat Cluster Doctor

Lokale Web-App für Analyse, kontrollierte Reparaturen und Herunterfahren der OpenShift-SNO-Cluster `minisno` und `mobilesno`. Das UI basiert auf PatternFly 6, das Backend ist eine kleine Go-Anwendung. `minisno` wird über den vorhandenen Kubeconfig-Kontext angesprochen; `mobilesno` verwendet zusätzlich den vorhandenen Mac-SSH-Schlüssel und die lokale OpenShift-Recovery-Kubeconfig auf dem Node. Dadurch funktioniert die Diagnose auch dann, wenn der externe OAuth-Token abgelaufen ist.

Die Oberfläche unterstützt Englisch und Deutsch. Englisch ist die Standardsprache; die Auswahl im Header wird lokal im Browser gespeichert.

## Sicherheitsmodell

- Die Mac-Kubeconfig wird **read-only** nach `/config/kubeconfig` gemountet.
- Cluster und Kontexte sind serverseitig allowgelistet; der Browser kann keine freien `oc`-Argumente senden.
- Reparaturvorschläge werden serverseitig erzeugt, sind zufällig referenziert und laufen nach 30 Minuten ab.
- Automatisch erlaubt ist derzeit nur `uncordon`, wenn der Node `Ready`, MCO `Done`, `currentConfig == desiredConfig` und `desiredDrain` ein Uncordon verlangt.
- CSR-Freigaben benötigen eine explizite Bestätigung im UI.
- Das Herunterfahren ist nur für einen einzelnen `Ready`-Node möglich, verlangt die exakte Cluster-ID und führt ausschließlich `systemctl poweroff` über einen OpenShift-Debug-Pod aus.
- Für `mobilesno` wird ausschließlich die einzelne Datei `~/.kube/mobilesno-recovery-kubeconfig` read-only eingebunden; das gesamte SSH-Verzeichnis wird nicht in den Container gemountet. Das Backend unterstützt bei Bedarf einen explizit konfigurierten SSH-Fallback.
- Der Container läuft als Non-Root, read-only, ohne Linux-Capabilities und ist nur an `127.0.0.1` gebunden.
- Das Laufzeit-Audit-Log enthält keine Tokens oder Kubeconfig-Inhalte.
- Dynamisch hinzugefügte API-Keys liegen mit Dateimodus `0600` im lokalen Podman-Volume `ocpdoctor-data`. Sie werden nie über die Cluster-API an den Browser zurückgegeben.

## Start mit Podman Desktop

Voraussetzungen:

- Podman Desktop ist installiert und seine Podman-Machine läuft.
- Der Kontext `minisno` existiert in `~/.kube/config`.
- Der Mac kann `core@10.10.10.220` per `~/.ssh/id_ed25519` ohne Passwort erreichen.
- `~/.kube/mobilesno-recovery-kubeconfig` ist vorhanden und nur für den lokalen Benutzer lesbar (`chmod 600`). Die Datei gehört nicht ins Repository.

```bash
./scripts/podman-up.sh
```

Danach: <http://localhost:8080>

Stoppen:

```bash
./scripts/podman-down.sh
```

Alternativ kann `podman compose up --build -d` mit der enthaltenen `compose.yaml` verwendet werden. Der Wrapper nutzt standardmäßig die von Podman Desktop installierte CLI unter `/opt/podman/bin/podman`.

## Docker und TrueNAS SCALE

Das Multi-Stage-Dockerfile unterstützt `linux/amd64` und `linux/arm64`. Compiler-Stages laufen auf der nativen Build-Plattform; damit lassen sich Images auf Apple-Silicon-Macs ohne emulierten Go-Compiler für x86-64 bauen:

```bash
podman build --platform linux/amd64 -t localhost/alfslab/ocpdoctor:truenas .
```

Für TrueNAS SCALE enthält `compose.truenas.yaml` die produktive Custom-App-Konfiguration. Das Beispiel veröffentlicht die Anwendung unter `10.10.10.34:8081`, weil Port 8080 auf `whitenas` bereits belegt ist. Die beiden Kubeconfig-Dateien müssen auf dem NAS unter `/mnt/wd/ocpdoctor/secrets/` liegen und Modus `0600` haben; `/mnt/wd/ocpdoctor/data` muss für UID/GID 1001 schreibbar sein. Keine Kubeconfig oder API-Keys gehören in das Image oder Repository.

Nach dem Import des Images kann die Compose-Datei in TrueNAS unter **Apps → Discover Apps → Custom App** verwendet werden. Für ein unveröffentlichtes lokales Image verhindert `pull_policy: never` einen Registry-Zugriff.

Abweichende SSH-Werte können beim Start gesetzt werden:

```bash
MOBILESNO_SSH_HOST=core@10.10.10.220 \
MOBILESNO_SSH_IDENTITY=/home/clusterdoctor/.ssh/id_ed25519 \
./scripts/podman-up.sh
```

Falls die Kubeconfig auf externe Zertifikatsdateien verweist, zuerst eine eigenständige, geflattete Datei außerhalb des Repositories anlegen und per Compose-Override mounten:

```bash
mkdir -p "$HOME/.cluster-doctor"
KUBECONFIG="$HOME/.kube/config" oc config view --raw --flatten > "$HOME/.cluster-doctor/kubeconfig"
chmod 600 "$HOME/.cluster-doctor/kubeconfig"
```

Dann in einer lokalen `compose.override.yaml` als Source `${HOME}/.cluster-doctor/kubeconfig` verwenden. Diese Datei niemals committen.

## Lokale Entwicklung

Backend (erwartet standardmäßig `/config/kubeconfig`; lokal daher Variable setzen):

```bash
KUBECONFIG="$HOME/.kube/config" STATIC_DIR=./web/dist go run ./cmd/server
```

Frontend mit Hot Reload:

```bash
cd web
npm install
npm run dev
```

Vite leitet `/api` an `localhost:8080` weiter.

## Erkannte Zustände

- Cluster nicht erreichbar
- Node `NotReady` oder `SchedulingDisabled`
- ClusterOperator `Degraded`, `Progressing` oder `Unavailable`
- Pending Pods
- `CrashLoopBackOff`, `ImagePullBackOff`, `ErrImagePull`
- nicht freigegebene CSRs
- abgelaufene oder abgewiesene Cluster-Anmeldung

## Cluster stoppen

Im Dashboard steht pro Cluster **Cluster stoppen** zur Verfügung. Zur Bestätigung muss die Cluster-ID (`minisno` oder `mobilesno`) eingegeben werden. Nach dem Poweroff ist der SNO-Cluster nicht mehr per API erreichbar und muss physisch oder über sein Out-of-Band-Management wieder gestartet werden.

## Cluster hinzufügen und entfernen

Über **Cluster hinzufügen** werden Anzeigename, eine eindeutige Cluster-ID, die HTTPS-API-URL und ein OpenShift-Bearer-Token erfasst. Cluster Doctor führt vor dem Speichern einen authentifizierten Node-Check aus. Für interne Cluster mit eigener CA kann die TLS-Prüfung ausdrücklich deaktiviert werden.

**Entfernen** löscht nur den lokalen Eintrag und einen von Cluster Doctor gespeicherten API-Key. Der OpenShift-Cluster und seine Ressourcen bleiben unverändert. Die Aktion verlangt zur Bestätigung die exakte Cluster-ID.

Ein Token kann beispielsweise mit einem bereits angemeldeten `oc` erzeugt bzw. angezeigt werden:

```bash
oc whoami -t
```

Behandle diesen Wert wie ein Passwort und verwende möglichst einen dedizierten ServiceAccount mit den tatsächlich benötigten Rechten.

Das System ist absichtlich konservativ. Weitere Reparaturen sollten als serverseitig validierte, eng begrenzte Aktionen ergänzt werden – niemals als frei ausführbarer Shell-Befehl aus dem Browser.

