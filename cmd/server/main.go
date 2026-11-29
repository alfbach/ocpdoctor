package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

type Cluster struct {
	ID                 string `json:"id"`
	Name               string `json:"name"`
	Context            string `json:"context"`
	APIURL             string `json:"apiUrl,omitempty"`
	CredentialType     string `json:"credentialType"`
	SSHHost            string `json:"-"`
	SSHIdentity        string `json:"-"`
	LocalKubeconfig    string `json:"-"`
	RecoveryKubeconfig string `json:"-"`
}

type Issue struct {
	Severity string `json:"severity"`
	Title    string `json:"title"`
	Detail   string `json:"detail"`
	Resource string `json:"resource,omitempty"`
}

type Repair struct {
	ID          string    `json:"id"`
	ClusterID   string    `json:"clusterId"`
	Title       string    `json:"title"`
	Description string    `json:"description"`
	Risk        string    `json:"risk"`
	Automatic   bool      `json:"automatic"`
	Action      string    `json:"-"`
	Target      string    `json:"-"`
	CreatedAt   time.Time `json:"-"`
}

type Analysis struct {
	Cluster       Cluster          `json:"cluster"`
	Status        string           `json:"status"`
	CheckedAt     time.Time        `json:"checkedAt"`
	DurationMs    int64            `json:"durationMs"`
	Summary       map[string]int   `json:"summary"`
	Issues        []Issue          `json:"issues"`
	Repairs       []Repair         `json:"repairs"`
	Version       string           `json:"version,omitempty"`
	Nodes         []map[string]any `json:"nodes"`
	OperatorState []map[string]any `json:"operators"`
	Error         string           `json:"error,omitempty"`
}

type AuditEvent struct {
	At        time.Time `json:"at"`
	ClusterID string    `json:"clusterId"`
	Action    string    `json:"action"`
	Target    string    `json:"target,omitempty"`
	Result    string    `json:"result"`
	Detail    string    `json:"detail,omitempty"`
}

type App struct {
	clusters map[string]Cluster
	dataDir  string
	mu       sync.RWMutex
	repairs  map[string]Repair
	audit    []AuditEvent
}

type objectList struct {
	Items []map[string]any `json:"items"`
}

type addClusterRequest struct {
	ID              string `json:"id"`
	Name            string `json:"name"`
	APIURL          string `json:"apiUrl"`
	APIKey          string `json:"apiKey"`
	InsecureSkipTLS bool   `json:"insecureSkipTls"`
}

var clusterIDPattern = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$`)

func main() {
	dataDir := env("CLUSTER_DATA_DIR", "/data")
	app := &App{clusters: loadClusters(dataDir), dataDir: dataDir, repairs: map[string]Repair{}, audit: []AuditEvent{}}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", app.health)
	mux.HandleFunc("GET /api/clusters", app.listClusters)
	mux.HandleFunc("POST /api/clusters", app.addCluster)
	mux.HandleFunc("DELETE /api/clusters/{id}", app.deleteCluster)
	mux.HandleFunc("POST /api/clusters/{id}/analyze", app.analyzeHandler)
	mux.HandleFunc("POST /api/clusters/{id}/remediate-safe", app.remediateSafe)
	mux.HandleFunc("POST /api/clusters/{id}/repairs/{repairID}", app.runRepair)
	mux.HandleFunc("POST /api/clusters/{id}/shutdown", app.shutdownCluster)
	mux.HandleFunc("GET /api/activity", app.activity)
	mux.Handle("/", spaHandler())

	addr := env("LISTEN_ADDR", ":8080")
	log.Printf("cluster-doctor listening on %s", addr)
	server := &http.Server{Addr: addr, Handler: requestLog(mux), ReadHeaderTimeout: 5 * time.Second}
	log.Fatal(server.ListenAndServe())
}

func loadClusters(dataDir string) map[string]Cluster {
	clusters := map[string]Cluster{
		"minisno": {ID: "minisno", Name: "Mini SNO", Context: env("MINISNO_CONTEXT", "minisno"), CredentialType: "kubeconfig-context"},
		"mobilesno": {
			ID:                 "mobilesno",
			Name:               "Mobile SNO",
			Context:            env("MOBILESNO_CONTEXT", "mobilesno"),
			APIURL:             "https://api.mobilesno.alfslab.com:6443",
			CredentialType:     "recovery-kubeconfig",
			SSHHost:            env("MOBILESNO_SSH_HOST", "core@10.10.10.220"),
			SSHIdentity:        env("MOBILESNO_SSH_IDENTITY", "/home/clusterdoctor/.ssh/id_ed25519"),
			LocalKubeconfig:    env("MOBILESNO_KUBECONFIG", "/config/mobilesno-recovery"),
			RecoveryKubeconfig: env("MOBILESNO_RECOVERY_KUBECONFIG", "/etc/kubernetes/static-pod-resources/kube-apiserver-certs/secrets/node-kubeconfigs/localhost-recovery.kubeconfig"),
		},
	}
	data, err := os.ReadFile(filepath.Join(dataDir, "clusters.json"))
	if err == nil {
		var stored []Cluster
		if json.Unmarshal(data, &stored) == nil {
			clusters = make(map[string]Cluster, len(stored))
			for _, cluster := range stored {
				cluster = hydrateCluster(cluster, dataDir)
				clusters[cluster.ID] = cluster
			}
		}
	}
	return clusters
}

func hydrateCluster(cluster Cluster, dataDir string) Cluster {
	switch cluster.ID {
	case "minisno":
		cluster.Context = env("MINISNO_CONTEXT", "minisno")
		cluster.CredentialType = "kubeconfig-context"
	case "mobilesno":
		cluster.Context = env("MOBILESNO_CONTEXT", "mobilesno")
		cluster.SSHHost = env("MOBILESNO_SSH_HOST", "core@10.10.10.220")
		cluster.SSHIdentity = env("MOBILESNO_SSH_IDENTITY", "/home/clusterdoctor/.ssh/id_ed25519")
		cluster.LocalKubeconfig = env("MOBILESNO_KUBECONFIG", "/config/mobilesno-recovery")
		cluster.RecoveryKubeconfig = env("MOBILESNO_RECOVERY_KUBECONFIG", "/etc/kubernetes/static-pod-resources/kube-apiserver-certs/secrets/node-kubeconfigs/localhost-recovery.kubeconfig")
		cluster.CredentialType = "recovery-kubeconfig"
	default:
		cluster.Context = cluster.ID
		cluster.LocalKubeconfig = filepath.Join(dataDir, "kubeconfigs", cluster.ID+".json")
		cluster.CredentialType = "api-key"
	}
	return cluster
}

func (a *App) health(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "time": time.Now()})
}

func (a *App) listClusters(w http.ResponseWriter, _ *http.Request) {
	a.mu.RLock()
	defer a.mu.RUnlock()
	items := make([]Cluster, 0, len(a.clusters))
	for _, cluster := range a.clusters {
		items = append(items, cluster)
	}
	sort.Slice(items, func(i, j int) bool { return items[i].ID < items[j].ID })
	writeJSON(w, http.StatusOK, items)
}

func (a *App) getCluster(id string) (Cluster, bool) {
	a.mu.RLock()
	defer a.mu.RUnlock()
	cluster, ok := a.clusters[id]
	return cluster, ok
}

func (a *App) addCluster(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, 256<<10)
	var request addClusterRequest
	if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
		writeError(w, http.StatusBadRequest, "invalid JSON request")
		return
	}
	request.ID = strings.ToLower(strings.TrimSpace(request.ID))
	request.Name = strings.TrimSpace(request.Name)
	request.APIURL = strings.TrimRight(strings.TrimSpace(request.APIURL), "/")
	request.APIKey = strings.TrimSpace(request.APIKey)
	if !clusterIDPattern.MatchString(request.ID) {
		writeError(w, http.StatusBadRequest, "cluster ID must contain lowercase letters, numbers or hyphens")
		return
	}
	if request.Name == "" || len(request.Name) > 80 {
		writeError(w, http.StatusBadRequest, "cluster name is required and must be at most 80 characters")
		return
	}
	parsedURL, err := url.Parse(request.APIURL)
	if err != nil || parsedURL.Scheme != "https" || parsedURL.Host == "" || parsedURL.Path != "" || parsedURL.User != nil || parsedURL.RawQuery != "" || parsedURL.Fragment != "" {
		writeError(w, http.StatusBadRequest, "API URL must be an HTTPS origin, for example https://api.example.com:6443")
		return
	}
	if request.APIKey == "" || len(request.APIKey) > 64<<10 {
		writeError(w, http.StatusBadRequest, "API key is required")
		return
	}
	if _, exists := a.getCluster(request.ID); exists {
		writeError(w, http.StatusConflict, "cluster ID already exists")
		return
	}

	kubeconfigDir := filepath.Join(a.dataDir, "kubeconfigs")
	if err := os.MkdirAll(kubeconfigDir, 0700); err != nil {
		writeError(w, http.StatusInternalServerError, "cluster storage is not writable")
		return
	}
	temporary, err := os.CreateTemp(kubeconfigDir, ".new-cluster-*.json")
	if err != nil {
		writeError(w, http.StatusInternalServerError, "cannot create credential file")
		return
	}
	temporaryPath := temporary.Name()
	defer os.Remove(temporaryPath)
	_ = temporary.Chmod(0600)
	kubeconfig := map[string]any{
		"apiVersion": "v1",
		"kind":       "Config",
		"clusters": []any{map[string]any{
			"name":    request.ID,
			"cluster": map[string]any{"server": request.APIURL, "insecure-skip-tls-verify": request.InsecureSkipTLS},
		}},
		"users": []any{map[string]any{"name": request.ID, "user": map[string]any{"token": request.APIKey}}},
		"contexts": []any{map[string]any{
			"name":    request.ID,
			"context": map[string]any{"cluster": request.ID, "user": request.ID, "namespace": "default"},
		}},
		"current-context": request.ID,
	}
	encoder := json.NewEncoder(temporary)
	encodeErr := encoder.Encode(kubeconfig)
	closeErr := temporary.Close()
	if encodeErr != nil || closeErr != nil {
		writeError(w, http.StatusInternalServerError, "cannot store credential file")
		return
	}

	testCluster := Cluster{ID: request.ID, Name: request.Name, Context: request.ID, APIURL: request.APIURL, CredentialType: "api-key", LocalKubeconfig: temporaryPath}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	var nodes objectList
	if err := a.ocJSON(ctx, testCluster, &nodes, "get", "nodes", "-o", "json"); err != nil {
		writeError(w, http.StatusBadGateway, "cluster validation failed: "+cleanError(err))
		return
	}
	if len(nodes.Items) == 0 {
		writeError(w, http.StatusBadGateway, "cluster validation returned no nodes")
		return
	}

	finalPath := filepath.Join(kubeconfigDir, request.ID+".json")
	if err := os.Rename(temporaryPath, finalPath); err != nil {
		writeError(w, http.StatusInternalServerError, "cannot activate credential file")
		return
	}
	cluster := testCluster
	cluster.LocalKubeconfig = finalPath
	a.mu.Lock()
	if _, exists := a.clusters[cluster.ID]; exists {
		a.mu.Unlock()
		_ = os.Remove(finalPath)
		writeError(w, http.StatusConflict, "cluster ID already exists")
		return
	}
	a.clusters[cluster.ID] = cluster
	if err := a.saveClustersLocked(); err != nil {
		delete(a.clusters, cluster.ID)
		a.mu.Unlock()
		_ = os.Remove(finalPath)
		writeError(w, http.StatusInternalServerError, "cannot persist cluster metadata")
		return
	}
	a.mu.Unlock()
	a.record(cluster.ID, "cluster-add", "cluster", "success", fmt.Sprintf("%d nodes validated", len(nodes.Items)))
	writeJSON(w, http.StatusCreated, cluster)
}

func (a *App) deleteCluster(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if r.Header.Get("X-Confirm-Delete") != "delete:"+id {
		writeError(w, http.StatusPreconditionRequired, "type the cluster ID to confirm removal")
		return
	}
	a.mu.Lock()
	cluster, ok := a.clusters[id]
	if !ok {
		a.mu.Unlock()
		writeError(w, http.StatusNotFound, "unknown cluster")
		return
	}
	delete(a.clusters, id)
	if err := a.saveClustersLocked(); err != nil {
		a.clusters[id] = cluster
		a.mu.Unlock()
		writeError(w, http.StatusInternalServerError, "cannot persist cluster removal")
		return
	}
	for repairID, repair := range a.repairs {
		if repair.ClusterID == id {
			delete(a.repairs, repairID)
		}
	}
	a.mu.Unlock()
	if cluster.CredentialType == "api-key" {
		credentialRoot := filepath.Join(a.dataDir, "kubeconfigs") + string(os.PathSeparator)
		if strings.HasPrefix(cluster.LocalKubeconfig, credentialRoot) {
			_ = os.Remove(cluster.LocalKubeconfig)
		}
	}
	a.record(id, "cluster-remove", "cluster", "success", "local connection and stored API key removed")
	w.WriteHeader(http.StatusNoContent)
}

func (a *App) saveClustersLocked() error {
	if err := os.MkdirAll(a.dataDir, 0700); err != nil {
		return err
	}
	items := make([]Cluster, 0, len(a.clusters))
	for _, cluster := range a.clusters {
		items = append(items, cluster)
	}
	sort.Slice(items, func(i, j int) bool { return items[i].ID < items[j].ID })
	data, err := json.MarshalIndent(items, "", "  ")
	if err != nil {
		return err
	}
	temporary := filepath.Join(a.dataDir, ".clusters.json.tmp")
	if err := os.WriteFile(temporary, data, 0600); err != nil {
		return err
	}
	return os.Rename(temporary, filepath.Join(a.dataDir, "clusters.json"))
}

func (a *App) analyzeHandler(w http.ResponseWriter, r *http.Request) {
	cluster, ok := a.getCluster(r.PathValue("id"))
	if !ok {
		writeError(w, http.StatusNotFound, "unknown cluster")
		return
	}
	analysis := a.analyze(r.Context(), cluster)
	// An unreachable cluster is a successful diagnostic result and must remain
	// renderable by the dashboard rather than being reduced to an HTTP error.
	writeJSON(w, http.StatusOK, analysis)
}

func (a *App) analyze(parent context.Context, cluster Cluster) Analysis {
	start := time.Now()
	result := Analysis{
		Cluster: cluster, CheckedAt: start, Status: "healthy",
		Summary: map[string]int{}, Issues: []Issue{}, Repairs: []Repair{}, Nodes: []map[string]any{}, OperatorState: []map[string]any{},
	}

	ctx, cancel := context.WithTimeout(parent, 25*time.Second)
	defer cancel()

	var nodes, operators, pods, mcps, csrs objectList
	if err := a.ocJSON(ctx, cluster, &nodes, "get", "nodes", "-o", "json"); err != nil {
		result.Error = cleanError(err)
		if isAuthenticationError(err) {
			result.Status = "authentication_required"
			result.Issues = append(result.Issues, Issue{
				Severity: "danger",
				Title:    "Cluster-Anmeldung abgelaufen",
				Detail:   "Die API ist erreichbar, lehnt aber die im Kubeconfig gespeicherte Anmeldung ab. Bitte den Kontext auf dem Mac mit oc login erneuern.",
				Resource: "context/" + cluster.Context,
			})
		} else {
			result.Status = "unreachable"
			result.Issues = append(result.Issues, Issue{Severity: "danger", Title: "Cluster nicht erreichbar", Detail: result.Error})
		}
		result.DurationMs = time.Since(start).Milliseconds()
		a.record(cluster.ID, "analyze", "cluster", "failed", result.Error)
		return result
	}
	_ = a.ocJSON(ctx, cluster, &operators, "get", "clusteroperators", "-o", "json")
	_ = a.ocJSON(ctx, cluster, &pods, "get", "pods", "-A", "-o", "json")
	_ = a.ocJSON(ctx, cluster, &mcps, "get", "mcp", "-o", "json")
	_ = a.ocJSON(ctx, cluster, &csrs, "get", "csr", "-o", "json")

	result.Summary["nodes"] = len(nodes.Items)
	for _, node := range nodes.Items {
		name := nestedString(node, "metadata", "name")
		ready := conditionTrue(nestedSlice(node, "status", "conditions"), "Ready")
		unschedulable := nestedBool(node, "spec", "unschedulable")
		state := "Ready"
		if !ready {
			state = "NotReady"
		}
		if unschedulable {
			state += ", SchedulingDisabled"
		}
		result.Nodes = append(result.Nodes, map[string]any{"name": name, "ready": ready, "unschedulable": unschedulable, "status": state})
		if !ready {
			result.Issues = append(result.Issues, Issue{Severity: "danger", Title: "Node ist nicht Ready", Detail: "Kubelet oder Node-Netzwerk prüfen.", Resource: "node/" + name})
		}
		if unschedulable {
			result.Issues = append(result.Issues, Issue{Severity: "warning", Title: "Node ist cordoned", Detail: "Neue Workloads können nicht eingeplant werden.", Resource: "node/" + name})
			annotations := nestedMap(node, "metadata", "annotations")
			current := stringValue(annotations["machineconfiguration.openshift.io/currentConfig"])
			desired := stringValue(annotations["machineconfiguration.openshift.io/desiredConfig"])
			mcoState := stringValue(annotations["machineconfiguration.openshift.io/state"])
			drain := stringValue(annotations["machineconfiguration.openshift.io/desiredDrain"])
			if ready && current != "" && current == desired && mcoState == "Done" && strings.HasPrefix(drain, "uncordon-") {
				repair := a.newRepair(cluster.ID, "Node sicher entcordonen", "MCO ist Done, CurrentConfig entspricht DesiredConfig und der Node ist Ready.", "low", true, "uncordon", name)
				result.Repairs = append(result.Repairs, repair)
			}
		}
	}

	for _, operator := range operators.Items {
		name := nestedString(operator, "metadata", "name")
		conditions := nestedSlice(operator, "status", "conditions")
		degraded := conditionTrue(conditions, "Degraded")
		progressing := conditionTrue(conditions, "Progressing")
		available := conditionTrue(conditions, "Available")
		status := "Available"
		if degraded {
			status = "Degraded"
		} else if progressing {
			status = "Progressing"
		} else if !available {
			status = "Unavailable"
		}
		result.OperatorState = append(result.OperatorState, map[string]any{"name": name, "status": status})
		if degraded || !available {
			severity := "warning"
			if degraded {
				severity = "danger"
			}
			result.Issues = append(result.Issues, Issue{Severity: severity, Title: "ClusterOperator " + status, Detail: conditionMessage(conditions, status), Resource: "clusteroperator/" + name})
		}
	}

	for _, pod := range pods.Items {
		phase := nestedString(pod, "status", "phase")
		ns, name := nestedString(pod, "metadata", "namespace"), nestedString(pod, "metadata", "name")
		if phase == "Pending" {
			result.Summary["pendingPods"]++
		}
		for _, raw := range nestedSlice(pod, "status", "containerStatuses") {
			cs, _ := raw.(map[string]any)
			waiting := nestedMap(cs, "state", "waiting")
			reason := stringValue(waiting["reason"])
			if reason == "CrashLoopBackOff" || reason == "ImagePullBackOff" || reason == "ErrImagePull" {
				result.Summary["failingPods"]++
				result.Issues = append(result.Issues, Issue{Severity: "danger", Title: reason, Detail: stringValue(waiting["message"]), Resource: ns + "/pod/" + name})
			}
		}
	}

	for _, csr := range csrs.Items {
		conditions := nestedSlice(csr, "status", "conditions")
		if len(conditions) == 0 {
			name := nestedString(csr, "metadata", "name")
			result.Summary["pendingCSRs"]++
			result.Issues = append(result.Issues, Issue{Severity: "warning", Title: "CSR wartet auf Freigabe", Detail: "Zertifikatsanfrage vor der Freigabe prüfen.", Resource: "csr/" + name})
			result.Repairs = append(result.Repairs, a.newRepair(cluster.ID, "CSR freigeben", "Gibt ausschließlich diese Zertifikatsanfrage frei.", "medium", false, "approve-csr", name))
		}
	}

	_ = mcps // Collected for future policy checks and visible through operator/node findings.
	result.Summary["issues"] = len(result.Issues)
	if hasSeverity(result.Issues, "danger") {
		result.Status = "critical"
	} else if len(result.Issues) > 0 {
		result.Status = "warning"
	}
	result.DurationMs = time.Since(start).Milliseconds()
	a.record(cluster.ID, "analyze", "cluster", "success", fmt.Sprintf("%d issues, %d repairs", len(result.Issues), len(result.Repairs)))
	return result
}

func isAuthenticationError(err error) bool {
	s := strings.ToLower(err.Error())
	return strings.Contains(s, "unauthorized") ||
		strings.Contains(s, "must be logged in") ||
		strings.Contains(s, "authentication required")
}

func (a *App) newRepair(clusterID, title, description, risk string, automatic bool, action, target string) Repair {
	b := make([]byte, 12)
	_, _ = rand.Read(b)
	r := Repair{ID: hex.EncodeToString(b), ClusterID: clusterID, Title: title, Description: description, Risk: risk, Automatic: automatic, Action: action, Target: target, CreatedAt: time.Now()}
	a.mu.Lock()
	defer a.mu.Unlock()
	for id, existing := range a.repairs {
		if time.Since(existing.CreatedAt) > 30*time.Minute {
			delete(a.repairs, id)
		}
	}
	a.repairs[r.ID] = r
	return r
}

func (a *App) runRepair(w http.ResponseWriter, r *http.Request) {
	cluster, ok := a.getCluster(r.PathValue("id"))
	if !ok {
		writeError(w, http.StatusNotFound, "unknown cluster")
		return
	}
	a.mu.RLock()
	repair, ok := a.repairs[r.PathValue("repairID")]
	a.mu.RUnlock()
	if !ok || repair.ClusterID != cluster.ID || time.Since(repair.CreatedAt) > 30*time.Minute {
		writeError(w, http.StatusGone, "repair proposal expired; analyze again")
		return
	}
	if !repair.Automatic && r.Header.Get("X-Confirm-Repair") != "confirmed" {
		writeError(w, http.StatusPreconditionRequired, "explicit confirmation required")
		return
	}
	if err := a.execute(r.Context(), cluster, repair); err != nil {
		a.record(cluster.ID, repair.Action, repair.Target, "failed", cleanError(err))
		writeError(w, http.StatusInternalServerError, cleanError(err))
		return
	}
	a.record(cluster.ID, repair.Action, repair.Target, "success", repair.Title)
	writeJSON(w, http.StatusOK, map[string]any{"status": "completed", "repair": repair})
}

func (a *App) remediateSafe(w http.ResponseWriter, r *http.Request) {
	cluster, ok := a.getCluster(r.PathValue("id"))
	if !ok {
		writeError(w, http.StatusNotFound, "unknown cluster")
		return
	}
	analysis := a.analyze(r.Context(), cluster)
	completed := []Repair{}
	for _, repair := range analysis.Repairs {
		if repair.Automatic {
			if err := a.execute(r.Context(), cluster, repair); err != nil {
				a.record(cluster.ID, repair.Action, repair.Target, "failed", cleanError(err))
				continue
			}
			completed = append(completed, repair)
			a.record(cluster.ID, repair.Action, repair.Target, "success", repair.Title)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"completed": completed, "analysis": analysis})
}

func (a *App) execute(parent context.Context, cluster Cluster, repair Repair) error {
	ctx, cancel := context.WithTimeout(parent, 20*time.Second)
	defer cancel()
	switch repair.Action {
	case "uncordon":
		return a.oc(ctx, cluster, "adm", "uncordon", repair.Target)
	case "approve-csr":
		return a.oc(ctx, cluster, "adm", "certificate", "approve", repair.Target)
	default:
		return errors.New("repair action is not allowlisted")
	}
}

// shutdownCluster deliberately exposes one fixed, high-risk operation instead
// of accepting commands from the browser. It only operates on an authenticated
// single-node cluster and requires a cluster-specific confirmation value.
func (a *App) shutdownCluster(w http.ResponseWriter, r *http.Request) {
	cluster, ok := a.getCluster(r.PathValue("id"))
	if !ok {
		writeError(w, http.StatusNotFound, "unknown cluster")
		return
	}
	if r.Header.Get("X-Confirm-Shutdown") != "shutdown:"+cluster.ID {
		writeError(w, http.StatusPreconditionRequired, "type the cluster ID to confirm shutdown")
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	var nodes objectList
	if err := a.ocJSON(ctx, cluster, &nodes, "get", "nodes", "-o", "json"); err != nil {
		a.record(cluster.ID, "shutdown", "cluster", "failed", cleanError(err))
		writeError(w, http.StatusBadGateway, cleanError(err))
		return
	}
	if len(nodes.Items) != 1 {
		writeError(w, http.StatusConflict, "shutdown is restricted to single-node clusters")
		return
	}
	node := nestedString(nodes.Items[0], "metadata", "name")
	if node == "" || !conditionTrue(nestedSlice(nodes.Items[0], "status", "conditions"), "Ready") {
		writeError(w, http.StatusConflict, "the single node must be Ready before shutdown")
		return
	}

	a.record(cluster.ID, "shutdown", "node/"+node, "started", "poweroff requested")
	go func() {
		shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 90*time.Second)
		defer shutdownCancel()
		err := a.oc(shutdownCtx, cluster, "debug", "node/"+node, "--", "chroot", "/host", "systemctl", "poweroff")
		if err != nil {
			// An API disconnect or timeout is expected once the only node powers off.
			detail := cleanError(err)
			if errors.Is(shutdownCtx.Err(), context.DeadlineExceeded) || strings.Contains(strings.ToLower(detail), "connection") {
				a.record(cluster.ID, "shutdown", "node/"+node, "submitted", "cluster became unavailable after poweroff request")
				return
			}
			a.record(cluster.ID, "shutdown", "node/"+node, "failed", detail)
			return
		}
		a.record(cluster.ID, "shutdown", "node/"+node, "success", "poweroff command completed")
	}()

	writeJSON(w, http.StatusAccepted, map[string]any{
		"status":  "shutdown_started",
		"node":    node,
		"message": "Der Poweroff-Befehl wurde über einen privilegierten OpenShift-Debug-Pod gestartet.",
	})
}

func (a *App) activity(w http.ResponseWriter, _ *http.Request) {
	a.mu.RLock()
	defer a.mu.RUnlock()
	items := append([]AuditEvent(nil), a.audit...)
	for i, j := 0, len(items)-1; i < j; i, j = i+1, j-1 {
		items[i], items[j] = items[j], items[i]
	}
	writeJSON(w, http.StatusOK, items)
}

func (a *App) record(clusterID, action, target, result, detail string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.audit = append(a.audit, AuditEvent{At: time.Now(), ClusterID: clusterID, Action: action, Target: target, Result: result, Detail: detail})
	if len(a.audit) > 200 {
		a.audit = a.audit[len(a.audit)-200:]
	}
}

func (a *App) ocJSON(ctx context.Context, cluster Cluster, dst any, args ...string) error {
	out, err := a.ocOutput(ctx, cluster, args...)
	if err != nil {
		return err
	}
	if err := json.Unmarshal(out, dst); err != nil {
		return fmt.Errorf("decode oc output: %w", err)
	}
	return nil
}

func (a *App) oc(ctx context.Context, cluster Cluster, args ...string) error {
	_, err := a.ocOutput(ctx, cluster, args...)
	return err
}

func (a *App) ocOutput(ctx context.Context, cluster Cluster, args ...string) ([]byte, error) {
	if cluster.LocalKubeconfig != "" {
		if _, err := os.Stat(cluster.LocalKubeconfig); err == nil {
			base := []string{"--kubeconfig", cluster.LocalKubeconfig, "--request-timeout=8s"}
			cmd := exec.CommandContext(ctx, env("OC_BINARY", "oc"), append(base, args...)...)
			out, err := cmd.CombinedOutput()
			if err != nil {
				return nil, fmt.Errorf("oc %s: %s", strings.Join(args, " "), strings.TrimSpace(string(out)))
			}
			return out, nil
		}
	}
	if cluster.SSHHost != "" {
		remoteArgs := make([]string, 0, len(args))
		for _, arg := range args {
			remoteArgs = append(remoteArgs, shellQuote(arg))
		}
		remoteCommand := "sudo env KUBECONFIG=" + shellQuote(cluster.RecoveryKubeconfig) + " oc --request-timeout=8s " + strings.Join(remoteArgs, " ")
		sshArgs := []string{
			"-o", "BatchMode=yes",
			"-o", "ConnectTimeout=8",
			"-o", "StrictHostKeyChecking=yes",
		}
		if cluster.SSHIdentity != "" {
			sshArgs = append(sshArgs, "-o", "IdentitiesOnly=yes", "-i", cluster.SSHIdentity)
		}
		sshArgs = append(sshArgs, cluster.SSHHost, remoteCommand)
		cmd := exec.CommandContext(ctx, env("SSH_BINARY", "ssh"), sshArgs...)
		out, err := cmd.CombinedOutput()
		if err != nil {
			return nil, fmt.Errorf("remote oc %s: %s", strings.Join(args, " "), strings.TrimSpace(string(out)))
		}
		return out, nil
	}
	base := []string{"--context", cluster.Context, "--request-timeout=8s"}
	cmd := exec.CommandContext(ctx, env("OC_BINARY", "oc"), append(base, args...)...)
	cmd.Env = append(os.Environ(), "KUBECONFIG="+env("KUBECONFIG", "/config/kubeconfig"))
	out, err := cmd.CombinedOutput()
	if err != nil {
		return nil, fmt.Errorf("oc %s: %s", strings.Join(args, " "), strings.TrimSpace(string(out)))
	}
	return out, nil
}

func shellQuote(value string) string {
	return "'" + strings.ReplaceAll(value, "'", "'\"'\"'") + "'"
}

func spaHandler() http.Handler {
	root := env("STATIC_DIR", "./web/dist")
	files := http.FileServer(http.Dir(root))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path := filepath.Join(root, filepath.Clean(r.URL.Path))
		if info, err := os.Stat(path); err == nil && !info.IsDir() {
			files.ServeHTTP(w, r)
			return
		}
		http.ServeFile(w, r, filepath.Join(root, "index.html"))
	})
}

func requestLog(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		next.ServeHTTP(w, r)
		log.Printf("%s %s %s", r.Method, r.URL.Path, time.Since(start).Round(time.Millisecond))
	})
}

func writeJSON(w http.ResponseWriter, code int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(value)
}
func writeError(w http.ResponseWriter, code int, message string) {
	writeJSON(w, code, map[string]string{"error": message})
}
func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
func cleanError(err error) string {
	s := err.Error()
	if len(s) > 800 {
		return s[:800] + "…"
	}
	return s
}
func stringValue(v any) string { s, _ := v.(string); return s }
func nestedMap(m map[string]any, path ...string) map[string]any {
	var v any = m
	for _, p := range path {
		n, ok := v.(map[string]any)
		if !ok {
			return map[string]any{}
		}
		v = n[p]
	}
	n, _ := v.(map[string]any)
	return n
}
func nestedString(m map[string]any, path ...string) string {
	if len(path) == 0 {
		return ""
	}
	parent := nestedMap(m, path[:len(path)-1]...)
	return stringValue(parent[path[len(path)-1]])
}
func nestedBool(m map[string]any, path ...string) bool {
	if len(path) == 0 {
		return false
	}
	parent := nestedMap(m, path[:len(path)-1]...)
	b, _ := parent[path[len(path)-1]].(bool)
	return b
}
func nestedSlice(m map[string]any, path ...string) []any {
	if len(path) == 0 {
		return nil
	}
	parent := nestedMap(m, path[:len(path)-1]...)
	v, _ := parent[path[len(path)-1]].([]any)
	return v
}
func conditionTrue(conditions []any, kind string) bool {
	for _, raw := range conditions {
		c, _ := raw.(map[string]any)
		if stringValue(c["type"]) == kind {
			return stringValue(c["status"]) == "True"
		}
	}
	return false
}
func conditionMessage(conditions []any, kind string) string {
	for _, raw := range conditions {
		c, _ := raw.(map[string]any)
		if stringValue(c["type"]) == kind {
			return stringValue(c["message"])
		}
	}
	return "Operatorzustand prüfen."
}
func hasSeverity(issues []Issue, severity string) bool {
	for _, issue := range issues {
		if issue.Severity == severity {
			return true
		}
	}
	return false
}
