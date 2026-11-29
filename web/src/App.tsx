import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  CardTitle,
  Checkbox,
  Content,
  Divider,
  EmptyState,
  EmptyStateBody,
  Flex,
  FlexItem,
  Gallery,
  GalleryItem,
  Label,
  Masthead,
  MastheadBrand,
  MastheadContent,
  MastheadMain,
  MastheadToggle,
  MenuToggle,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Page,
  PageSection,
  PageSidebar,
  PageSidebarBody,
  Progress,
  ProgressMeasureLocation,
  SkipToContent,
  Spinner,
  TextInput,
  Title,
  Toolbar,
  ToolbarContent,
  ToolbarItem
} from '@patternfly/react-core';
import {
  CheckCircleIcon,
  ExclamationCircleIcon,
  ExclamationTriangleIcon,
  HistoryIcon,
  LanguageIcon,
  OutlinedClockIcon,
  PlusCircleIcon,
  PowerOffIcon,
  RedhatIcon,
  SearchIcon,
  ServerIcon,
  ShieldAltIcon,
  SyncAltIcon,
  TrashIcon,
  WrenchIcon
} from '@patternfly/react-icons';
import { Table, Tbody, Td, Th, Thead, Tr } from '@patternfly/react-table';

type Cluster = { id: string; name: string; context: string; apiUrl?: string; credentialType: string };
type Issue = { severity: 'danger' | 'warning' | 'info'; title: string; detail: string; resource?: string };
type Repair = { id: string; clusterId: string; title: string; description: string; risk: string; automatic: boolean };
type Analysis = {
  cluster: Cluster;
  status: 'healthy' | 'warning' | 'critical' | 'unreachable' | 'authentication_required';
  checkedAt: string;
  durationMs: number;
  summary: Record<string, number>;
  issues: Issue[];
  repairs: Repair[];
  nodes: Array<{ name: string; ready: boolean; unschedulable: boolean; status: string }>;
  operators: Array<{ name: string; status: string }>;
  error?: string;
};
type AuditEvent = { at: string; clusterId: string; action: string; target?: string; result: string; detail?: string };
type Language = 'en' | 'de';

const translations = {
  en: {
    addCluster: 'Add cluster', restrictedWrites: 'Write operations are limited to validated repairs.', skip: 'Skip to content',
    heroTitle: 'Cluster health, without the guesswork.', heroText: 'Post-restart checks, reliable diagnostics, and controlled repairs for your single-node clusters.',
    context: 'Context', remove: 'Remove', stop: 'Stop cluster', safeRepairs: 'Safe repairs', analyzeNow: 'Analyze now',
    readyTitle: 'Ready for a cluster check', readyText: 'The analysis reads nodes, ClusterOperators, pods, MachineConfig, and CSRs without making changes.',
    addFirst: 'Add an OpenShift cluster from the navigation first.', startAnalysis: 'Start analysis', overallStatus: 'Overall status', nodes: 'Nodes', operators: 'ClusterOperators', workloads: 'Workloads',
    conspicuous: 'affected', allAvailable: 'All available', findings: 'Findings', noErrors: 'No issues detected', healthyDetail: 'The checked areas of the cluster are healthy.',
    repairSuggestions: 'Repair suggestions', noAction: 'No action required', noAllowlistedRepair: 'No allowlisted repair is currently available.', lowRisk: 'Low risk', confirmationNeeded: 'Confirmation required', run: 'Run',
    analysisIn: 'Analysis in', recentActivity: 'Recent activity', refresh: 'Refresh', time: 'Time', cluster: 'Cluster', action: 'Action', target: 'Target', result: 'Result', noActivity: 'No activity in this runtime yet.',
    confirmRepair: 'Confirm repair', mutationWarning: 'This action changes cluster state and is recorded in the audit log.', confirmRun: 'Confirm and run', cancel: 'Cancel',
    confirmStop: 'Really stop the cluster?', stopWarning: 'This action completely powers off the only node.', stopDetail: 'The cluster will no longer be reachable through the API and must be started again on the device or through out-of-band management.', typeToConfirm: 'Enter to confirm', shutdownNow: 'Shut down now',
    addTitle: 'Add OpenShift cluster', keyStorage: 'The API key is validated against the cluster first and then stored only in the local Podman volume.', displayName: 'Display name', clusterId: 'Cluster ID', idHint: 'Lowercase letters, numbers, and hyphens; also used as confirmation text.', apiUrl: 'API URL', apiKey: 'API key / bearer token', insecureTls: 'Do not verify the TLS certificate (internal test clusters only)', validateAdd: 'Validate and add',
    removeTitle: 'Remove cluster from Cluster Doctor?', removeWarning: 'The OpenShift cluster itself is not deleted or changed.', removeDetail: 'The local entry and an API key stored by Cluster Doctor are permanently removed.', removeAccess: 'Remove access',
    analysisFailed: 'Analysis failed', repairFailed: 'Repair failed', shutdownFailed: 'Shutdown failed', addFailed: 'Cluster could not be added', removeFailed: 'Cluster could not be removed', noSafeRepair: 'No safe automatic repair is required.', safeRepairsDone: 'safe repair(s) completed.', checkedAdded: 'was validated and added.', executed: 'was executed.', shutdownStarted: 'is shutting down in a controlled manner. The cluster will remain unavailable until it is started manually.', removedMessage: 'was removed from Cluster Doctor. The OpenShift cluster was not changed.', noDetails: 'No further details are available.'
  },
  de: {
    addCluster: 'Cluster hinzufügen', restrictedWrites: 'Schreibzugriffe sind auf geprüfte Reparaturen beschränkt.', skip: 'Zum Inhalt',
    heroTitle: 'Cluster Health, ohne Blindflug.', heroText: 'Post-Restart-Checks, belastbare Diagnose und kontrollierte Reparaturen für deine Single-Node-Cluster.',
    context: 'Kontext', remove: 'Entfernen', stop: 'Cluster stoppen', safeRepairs: 'Sichere Reparaturen', analyzeNow: 'Jetzt analysieren',
    readyTitle: 'Bereit für den Cluster-Check', readyText: 'Die Analyse liest Nodes, ClusterOperators, Pods, MachineConfig und CSRs. Es werden dabei keine Änderungen vorgenommen.',
    addFirst: 'Füge zuerst einen OpenShift-Cluster über die Navigation hinzu.', startAnalysis: 'Analyse starten', overallStatus: 'Gesamtstatus', nodes: 'Nodes', operators: 'ClusterOperators', workloads: 'Workloads',
    conspicuous: 'auffällig', allAvailable: 'Alle verfügbar', findings: 'Befunde', noErrors: 'Keine Fehler erkannt', healthyDetail: 'Der Cluster zeigt in den geprüften Bereichen einen gesunden Zustand.',
    repairSuggestions: 'Reparaturvorschläge', noAction: 'Kein Eingriff nötig', noAllowlistedRepair: 'Es liegt aktuell keine allowgelistete Reparatur vor.', lowRisk: 'Niedriges Risiko', confirmationNeeded: 'Bestätigung nötig', run: 'Ausführen',
    analysisIn: 'Analyse in', recentActivity: 'Letzte Aktivitäten', refresh: 'Aktualisieren', time: 'Zeit', cluster: 'Cluster', action: 'Aktion', target: 'Ziel', result: 'Ergebnis', noActivity: 'Noch keine Aktivitäten in dieser Laufzeit.',
    confirmRepair: 'Reparatur bestätigen', mutationWarning: 'Diese Aktion verändert den Clusterzustand und wird im Audit-Log protokolliert.', confirmRun: 'Bestätigen und ausführen', cancel: 'Abbrechen',
    confirmStop: 'Cluster wirklich stoppen?', stopWarning: 'Diese Aktion fährt den einzigen Node vollständig herunter.', stopDetail: 'Der Cluster ist anschließend nicht mehr per API erreichbar und muss am Gerät oder über dessen Out-of-Band-Management wieder gestartet werden.', typeToConfirm: 'Zur Bestätigung eingeben', shutdownNow: 'Jetzt herunterfahren',
    addTitle: 'OpenShift-Cluster hinzufügen', keyStorage: 'Der API-Key wird zuerst gegen den Cluster geprüft und anschließend nur im lokalen Podman-Datenträger gespeichert.', displayName: 'Anzeigename', clusterId: 'Cluster-ID', idHint: 'Kleinbuchstaben, Zahlen und Bindestriche; dient auch als Bestätigungstext.', apiUrl: 'API-URL', apiKey: 'API-Key / Bearer-Token', insecureTls: 'TLS-Zertifikat nicht prüfen (nur für interne Testcluster)', validateAdd: 'Prüfen und hinzufügen',
    removeTitle: 'Cluster aus Cluster Doctor entfernen?', removeWarning: 'Der OpenShift-Cluster selbst wird nicht gelöscht oder verändert.', removeDetail: 'Der lokale Eintrag und ein in Cluster Doctor gespeicherter API-Key werden dauerhaft entfernt.', removeAccess: 'Zugang entfernen',
    analysisFailed: 'Analyse fehlgeschlagen', repairFailed: 'Reparatur fehlgeschlagen', shutdownFailed: 'Herunterfahren fehlgeschlagen', addFailed: 'Cluster konnte nicht hinzugefügt werden', removeFailed: 'Cluster konnte nicht entfernt werden', noSafeRepair: 'Keine sichere automatische Reparatur erforderlich.', safeRepairsDone: 'sichere Reparatur(en) ausgeführt.', checkedAdded: 'wurde geprüft und hinzugefügt.', executed: 'wurde ausgeführt.', shutdownStarted: 'wird kontrolliert heruntergefahren. Der Cluster ist danach bis zum manuellen Start nicht erreichbar.', removedMessage: 'wurde aus Cluster Doctor entfernt. Der OpenShift-Cluster wurde nicht verändert.', noDetails: 'Keine weiteren Details verfügbar.'
  }
};

const statusMap = (language: Language) => ({
  healthy: { label: 'Healthy', color: 'green' as const, icon: <CheckCircleIcon /> },
  warning: { label: language === 'de' ? 'Warnung' : 'Warning', color: 'orange' as const, icon: <ExclamationTriangleIcon /> },
  critical: { label: language === 'de' ? 'Kritisch' : 'Critical', color: 'red' as const, icon: <ExclamationCircleIcon /> },
  unreachable: { label: language === 'de' ? 'Nicht erreichbar' : 'Unreachable', color: 'grey' as const, icon: <ExclamationCircleIcon /> },
  authentication_required: { label: language === 'de' ? 'Anmeldung nötig' : 'Authentication required', color: 'orange' as const, icon: <ShieldAltIcon /> }
});

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data as T;
}

export function App() {
  const [language, setLanguage] = useState<Language>(() => localStorage.getItem('cluster-doctor-language') === 'de' ? 'de' : 'en');
  const text = translations[language];
  const statuses = statusMap(language);
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [selected, setSelected] = useState('minisno');
  const [analyses, setAnalyses] = useState<Record<string, Analysis>>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [activity, setActivity] = useState<AuditEvent[]>([]);
  const [message, setMessage] = useState<{ type: 'success' | 'danger' | 'info'; text: string }>();
  const [confirmRepair, setConfirmRepair] = useState<Repair>();
  const [confirmShutdown, setConfirmShutdown] = useState<Cluster>();
  const [shutdownText, setShutdownText] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [addBusy, setAddBusy] = useState(false);
  const [newCluster, setNewCluster] = useState({ id: '', name: '', apiUrl: '', apiKey: '', insecureSkipTls: false });
  const [confirmDelete, setConfirmDelete] = useState<Cluster>();
  const [deleteText, setDeleteText] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const refreshActivity = useCallback(async () => {
    try {
      const items = await api<AuditEvent[] | null>('/api/activity');
      setActivity(Array.isArray(items) ? items : []);
    } catch { /* health remains visible elsewhere */ }
  }, []);

  const refreshClusters = useCallback(async () => {
    const items = await api<Cluster[]>('/api/clusters');
    setClusters(items);
    return items;
  }, []);

  useEffect(() => {
    refreshClusters().catch((error) => setMessage({ type: 'danger', text: error.message }));
    refreshActivity();
  }, [refreshActivity, refreshClusters]);

  useEffect(() => {
    localStorage.setItem('cluster-doctor-language', language);
    document.documentElement.lang = language;
    document.title = language === 'de' ? 'Red Hat Cluster Doctor' : 'Red Hat Cluster Doctor';
  }, [language]);

  const analyze = useCallback(async (id: string) => {
    setBusy((value) => ({ ...value, [id]: true }));
    setMessage(undefined);
    try {
      const result = await api<Analysis>(`/api/clusters/${id}/analyze`, { method: 'POST' });
      setAnalyses((value) => ({ ...value, [id]: result }));
    } catch (error) {
      setMessage({ type: 'danger', text: error instanceof Error ? error.message : text.analysisFailed });
    } finally {
      setBusy((value) => ({ ...value, [id]: false }));
      refreshActivity();
    }
  }, [refreshActivity, text.analysisFailed]);

  const remediateSafe = async (id: string) => {
    setBusy((value) => ({ ...value, [id]: true }));
    try {
      const result = await api<{ completed: Repair[] }>(`/api/clusters/${id}/remediate-safe`, { method: 'POST' });
      setMessage({ type: 'success', text: result.completed.length ? `${result.completed.length} ${text.safeRepairsDone}` : text.noSafeRepair });
      await analyze(id);
    } catch (error) {
      setMessage({ type: 'danger', text: error instanceof Error ? error.message : text.repairFailed });
    } finally {
      setBusy((value) => ({ ...value, [id]: false }));
    }
  };

  const executeRepair = async (repair: Repair) => {
    setConfirmRepair(undefined);
    setBusy((value) => ({ ...value, [repair.clusterId]: true }));
    try {
      await api(`/api/clusters/${repair.clusterId}/repairs/${repair.id}`, {
        method: 'POST', headers: repair.automatic ? undefined : { 'X-Confirm-Repair': 'confirmed' }
      });
      setMessage({ type: 'success', text: `${localizedRepair(repair, language).title} ${text.executed}` });
      await analyze(repair.clusterId);
    } catch (error) {
      setMessage({ type: 'danger', text: error instanceof Error ? error.message : text.repairFailed });
    } finally {
      setBusy((value) => ({ ...value, [repair.clusterId]: false }));
    }
  };

  const shutdownCluster = async (cluster: Cluster) => {
    setConfirmShutdown(undefined);
    setShutdownText('');
    setBusy((value) => ({ ...value, [cluster.id]: true }));
    try {
      await api(`/api/clusters/${cluster.id}/shutdown`, {
        method: 'POST', headers: { 'X-Confirm-Shutdown': `shutdown:${cluster.id}` }
      });
      setMessage({ type: 'info', text: `${cluster.name} ${text.shutdownStarted}` });
      await refreshActivity();
    } catch (error) {
      setMessage({ type: 'danger', text: error instanceof Error ? error.message : text.shutdownFailed });
    } finally {
      setBusy((value) => ({ ...value, [cluster.id]: false }));
    }
  };

  const addCluster = async () => {
    setAddBusy(true);
    setMessage(undefined);
    try {
      const cluster = await api<Cluster>('/api/clusters', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newCluster)
      });
      await refreshClusters();
      setSelected(cluster.id);
      setAddOpen(false);
      setNewCluster({ id: '', name: '', apiUrl: '', apiKey: '', insecureSkipTls: false });
      setMessage({ type: 'success', text: `${cluster.name} ${text.checkedAdded}` });
      await analyze(cluster.id);
    } catch (error) {
      setMessage({ type: 'danger', text: error instanceof Error ? error.message : text.addFailed });
    } finally {
      setAddBusy(false);
    }
  };

  const removeCluster = async (cluster: Cluster) => {
    try {
      await api(`/api/clusters/${cluster.id}`, {
        method: 'DELETE', headers: { 'X-Confirm-Delete': `delete:${cluster.id}` }
      });
      const items = await refreshClusters();
      setAnalyses((value) => { const next = { ...value }; delete next[cluster.id]; return next; });
      setSelected(items[0]?.id ?? '');
      setConfirmDelete(undefined);
      setDeleteText('');
      setMessage({ type: 'success', text: `${cluster.name} ${text.removedMessage}` });
      await refreshActivity();
    } catch (error) {
      setMessage({ type: 'danger', text: error instanceof Error ? error.message : text.removeFailed });
    }
  };

  const current = analyses[selected];
  const degradedOperators = useMemo(() => current?.operators.filter((operator) => operator.status !== 'Available') ?? [], [current]);

  const header = (
    <Masthead>
      <MastheadMain>
        <MastheadToggle>
          <MenuToggle variant="plain" aria-label={language === 'de' ? 'Navigation ein-/ausblenden' : 'Toggle navigation'} onClick={() => setSidebarOpen(!sidebarOpen)} />
        </MastheadToggle>
        <MastheadBrand>
          <div className="brand-lockup">
            <RedhatIcon aria-hidden="true" /><span>Red Hat</span><b>Cluster Doctor</b>
          </div>
        </MastheadBrand>
      </MastheadMain>
      <MastheadContent>
        <Toolbar><ToolbarContent>
          <ToolbarItem align={{ default: 'alignEnd' }}><Label color="blue" icon={<ShieldAltIcon />}>Local operations</Label></ToolbarItem>
          <ToolbarItem><span className="credential-note">Kubeconfig · read-only mount</span></ToolbarItem>
          <ToolbarItem><label className="language-picker"><LanguageIcon aria-hidden="true" /><select value={language} onChange={(event) => setLanguage(event.target.value as Language)} aria-label="Language"><option value="en">English</option><option value="de">Deutsch</option></select></label></ToolbarItem>
        </ToolbarContent></Toolbar>
      </MastheadContent>
    </Masthead>
  );

  const sidebar = (
    <PageSidebar isSidebarOpen={sidebarOpen}>
      <PageSidebarBody>
        <div className="sidebar-heading">CLUSTERS</div>
        {clusters.map((cluster) => {
          const state = analyses[cluster.id]?.status;
          return (
            <button key={cluster.id} className={`cluster-nav ${selected === cluster.id ? 'active' : ''}`} onClick={() => setSelected(cluster.id)}>
              <ServerIcon /><span><strong>{cluster.name}</strong><small>{cluster.context}</small></span>
              <i className={`health-dot ${state ?? 'unknown'}`} />
            </button>
          );
        })}
        <Button className="add-cluster-button" variant="secondary" icon={<PlusCircleIcon />} onClick={() => setAddOpen(true)}>{text.addCluster}</Button>
        <Divider />
        <div className="sidebar-note"><ShieldAltIcon /><span>{text.restrictedWrites}</span></div>
      </PageSidebarBody>
    </PageSidebar>
  );

  return (
    <Page masthead={header} sidebar={sidebar} skipToContent={<SkipToContent href="#main-content">{text.skip}</SkipToContent>}>
      <PageSection id="main-content" className="hero-section">
        <Flex justifyContent={{ default: 'justifyContentSpaceBetween' }} alignItems={{ default: 'alignItemsCenter' }}>
          <FlexItem>
            <div className="eyebrow">OPENSHIFT FLEET OPERATIONS</div>
            <Title headingLevel="h1" size="2xl">{text.heroTitle}</Title>
            <Content component="p">{text.heroText}</Content>
          </FlexItem>
          <FlexItem><div className="hero-mark"><WrenchIcon /></div></FlexItem>
        </Flex>
      </PageSection>

      <PageSection className="content-section">
        {message && <Alert isInline variant={message.type} title={message.text} className="page-alert" actionClose={<Button variant="plain" onClick={() => setMessage(undefined)}>×</Button>} />}

        <Flex justifyContent={{ default: 'justifyContentSpaceBetween' }} alignItems={{ default: 'alignItemsCenter' }} className="section-toolbar">
          <FlexItem>
            <Title headingLevel="h2">{clusters.find((cluster) => cluster.id === selected)?.name ?? selected}</Title>
            <span className="subtle">{clusters.find((cluster) => cluster.id === selected)?.apiUrl || `${text.context}: ${clusters.find((cluster) => cluster.id === selected)?.context ?? '—'}`}</span>
          </FlexItem>
          <FlexItem>
            <Flex>
              <FlexItem><Button variant="secondary" icon={<TrashIcon />} isDisabled={!selected || busy[selected]} onClick={() => {
                const cluster = clusters.find((item) => item.id === selected);
                if (cluster) { setDeleteText(''); setConfirmDelete(cluster); }
              }}>{text.remove}</Button></FlexItem>
              <FlexItem><Button variant="danger" icon={<PowerOffIcon />} isDisabled={!selected || busy[selected]} onClick={() => {
                const cluster = clusters.find((item) => item.id === selected);
                if (cluster) { setShutdownText(''); setConfirmShutdown(cluster); }
              }}>{text.stop}</Button></FlexItem>
              <FlexItem><Button variant="secondary" icon={<WrenchIcon />} isDisabled={!selected || busy[selected]} onClick={() => remediateSafe(selected)}>{text.safeRepairs}</Button></FlexItem>
              <FlexItem><Button variant="primary" icon={busy[selected] ? <Spinner size="sm" /> : <SyncAltIcon />} isDisabled={!selected || busy[selected]} onClick={() => analyze(selected)}>{text.analyzeNow}</Button></FlexItem>
            </Flex>
          </FlexItem>
        </Flex>

        {!current ? (
          <Card className="welcome-card"><CardBody>
            <EmptyState icon={SearchIcon} titleText={text.readyTitle} headingLevel="h2">
              <EmptyStateBody>{selected ? text.readyText : text.addFirst}</EmptyStateBody>
              <Button variant="primary" onClick={() => selected ? analyze(selected) : setAddOpen(true)} isLoading={busy[selected]}>{selected ? text.startAnalysis : text.addCluster}</Button>
            </EmptyState>
          </CardBody></Card>
        ) : (
          <>
            <Gallery hasGutter minWidths={{ default: '240px' }} className="metric-grid">
              <GalleryItem><MetricCard label={text.overallStatus} value={statuses[current.status].label} icon={statuses[current.status].icon} tone={current.status} /></GalleryItem>
              <GalleryItem><MetricCard label={text.nodes} value={`${current.nodes.filter((n) => n.ready).length}/${current.nodes.length} Ready`} icon={<ServerIcon />} tone={current.nodes.every((n) => n.ready) ? 'healthy' : 'critical'} /></GalleryItem>
              <GalleryItem><MetricCard label={text.operators} value={degradedOperators.length ? `${degradedOperators.length} ${text.conspicuous}` : text.allAvailable} icon={<ShieldAltIcon />} tone={degradedOperators.length ? 'warning' : 'healthy'} /></GalleryItem>
              <GalleryItem><MetricCard label={text.workloads} value={`${current.summary.pendingPods ?? 0} Pending`} icon={<OutlinedClockIcon />} tone={(current.summary.pendingPods ?? 0) > 0 ? 'warning' : 'healthy'} /></GalleryItem>
            </Gallery>

            <div className="two-column">
              <Card>
                <CardHeader><CardTitle><ExclamationTriangleIcon /> {text.findings} <Badge isRead>{current.issues.length}</Badge></CardTitle></CardHeader>
                <CardBody className="flush-body">
                  {current.issues.length === 0 ? <div className="all-clear"><CheckCircleIcon /><div><strong>{text.noErrors}</strong><span>{text.healthyDetail}</span></div></div> : current.issues.map((issue, index) => <IssueRow key={`${issue.resource}-${index}`} issue={localizedIssue(issue, language)} noDetails={text.noDetails} />)}
                </CardBody>
              </Card>

              <Card>
                <CardHeader><CardTitle><WrenchIcon /> {text.repairSuggestions} <Badge isRead>{current.repairs.length}</Badge></CardTitle></CardHeader>
                <CardBody className="flush-body">
                  {current.repairs.length === 0 ? <div className="all-clear neutral"><ShieldAltIcon /><div><strong>{text.noAction}</strong><span>{text.noAllowlistedRepair}</span></div></div> : current.repairs.map((repair) => (
                    <div className="repair-row" key={repair.id}>
                      <div><Flex><FlexItem><strong>{localizedRepair(repair, language).title}</strong></FlexItem><FlexItem><Label color={repair.risk === 'low' ? 'green' : 'orange'} isCompact>{repair.risk === 'low' ? text.lowRisk : text.confirmationNeeded}</Label></FlexItem></Flex><p>{localizedRepair(repair, language).description}</p></div>
                      <Button variant={repair.automatic ? 'secondary' : 'danger'} size="sm" onClick={() => repair.automatic ? executeRepair(repair) : setConfirmRepair(repair)}>{text.run}</Button>
                    </div>
                  ))}
                </CardBody>
              </Card>
            </div>

            <Card className="operator-card">
              <CardHeader><CardTitle>ClusterOperators</CardTitle><span className="subtle">{text.analysisIn} {current.durationMs} ms · {new Date(current.checkedAt).toLocaleString(language === 'de' ? 'de-AT' : 'en-US')}</span></CardHeader>
              <CardBody>
                <div className="operator-cloud">{current.operators.map((operator) => <Label key={operator.name} color={operator.status === 'Available' ? 'green' : operator.status === 'Degraded' ? 'red' : 'orange'} isCompact icon={operator.status === 'Available' ? <CheckCircleIcon /> : <ExclamationTriangleIcon />}>{operator.name}</Label>)}</div>
              </CardBody>
            </Card>
          </>
        )}

        <Card className="activity-card">
          <CardHeader><CardTitle><HistoryIcon /> {text.recentActivity}</CardTitle><Button variant="link" isInline onClick={refreshActivity}>{text.refresh}</Button></CardHeader>
          <CardBody>
            <Table aria-label={text.recentActivity} variant="compact">
              <Thead><Tr><Th>{text.time}</Th><Th>{text.cluster}</Th><Th>{text.action}</Th><Th>{text.target}</Th><Th>{text.result}</Th></Tr></Thead>
              <Tbody>{activity.slice(0, 10).map((event, index) => <Tr key={`${event.at}-${index}`}><Td>{new Date(event.at).toLocaleTimeString(language === 'de' ? 'de-AT' : 'en-US')}</Td><Td>{event.clusterId}</Td><Td>{localizedAction(event.action, language)}</Td><Td>{event.target || '—'}</Td><Td><Label color={event.result === 'success' ? 'green' : 'red'} isCompact>{localizedResult(event.result, language)}</Label></Td></Tr>)}</Tbody>
            </Table>
            {!activity.length && <div className="empty-table">{text.noActivity}</div>}
          </CardBody>
        </Card>
      </PageSection>

      <Modal isOpen={Boolean(confirmRepair)} onClose={() => setConfirmRepair(undefined)} variant="small">
        <ModalHeader title={text.confirmRepair} titleIconVariant="warning" />
        <ModalBody><p><strong>{confirmRepair && localizedRepair(confirmRepair, language).title}</strong></p><p>{confirmRepair && localizedRepair(confirmRepair, language).description}</p><Alert isInline variant="warning" isPlain title={text.mutationWarning} /></ModalBody>
        <ModalFooter><Button variant="danger" onClick={() => confirmRepair && executeRepair(confirmRepair)}>{text.confirmRun}</Button><Button variant="link" onClick={() => setConfirmRepair(undefined)}>{text.cancel}</Button></ModalFooter>
      </Modal>

      <Modal isOpen={Boolean(confirmShutdown)} onClose={() => { setConfirmShutdown(undefined); setShutdownText(''); }} variant="small">
        <ModalHeader title={text.confirmStop} titleIconVariant="danger" />
        <ModalBody>
          <Alert isInline variant="danger" title={text.stopWarning} />
          <p className="shutdown-copy">{text.stopDetail}</p>
          <label className="shutdown-label" htmlFor="shutdown-confirmation">{text.typeToConfirm} <strong>{confirmShutdown?.id}</strong>:</label>
          <TextInput id="shutdown-confirmation" value={shutdownText} onChange={(_event, value) => setShutdownText(value)} aria-label={text.typeToConfirm} />
        </ModalBody>
        <ModalFooter>
          <Button variant="danger" icon={<PowerOffIcon />} isDisabled={shutdownText !== confirmShutdown?.id} onClick={() => confirmShutdown && shutdownCluster(confirmShutdown)}>{text.shutdownNow}</Button>
          <Button variant="link" onClick={() => { setConfirmShutdown(undefined); setShutdownText(''); }}>{text.cancel}</Button>
        </ModalFooter>
      </Modal>

      <Modal isOpen={addOpen} onClose={() => !addBusy && setAddOpen(false)} variant="medium">
        <ModalHeader title={text.addTitle} titleIconVariant="info" />
        <ModalBody>
          <p className="modal-intro">{text.keyStorage}</p>
          <div className="cluster-form">
            <label htmlFor="cluster-name">{text.displayName}</label>
            <TextInput id="cluster-name" value={newCluster.name} onChange={(_event, value) => setNewCluster((item) => ({ ...item, name: value }))} placeholder={language === 'de' ? 'Produktions-SNO' : 'Production SNO'} />
            <label htmlFor="cluster-id">{text.clusterId}</label>
            <TextInput id="cluster-id" value={newCluster.id} onChange={(_event, value) => setNewCluster((item) => ({ ...item, id: value.toLowerCase().replace(/[^a-z0-9-]/g, '') }))} placeholder="production-sno" />
            <small>{text.idHint}</small>
            <label htmlFor="cluster-api-url">{text.apiUrl}</label>
            <TextInput id="cluster-api-url" value={newCluster.apiUrl} onChange={(_event, value) => setNewCluster((item) => ({ ...item, apiUrl: value }))} placeholder="https://api.cluster.example.com:6443" />
            <label htmlFor="cluster-api-key">{text.apiKey}</label>
            <TextInput id="cluster-api-key" type="password" value={newCluster.apiKey} onChange={(_event, value) => setNewCluster((item) => ({ ...item, apiKey: value }))} autoComplete="off" />
            <Checkbox id="cluster-insecure" label={text.insecureTls} isChecked={newCluster.insecureSkipTls} onChange={(_event, checked) => setNewCluster((item) => ({ ...item, insecureSkipTls: checked }))} />
          </div>
        </ModalBody>
        <ModalFooter>
          <Button variant="primary" icon={<PlusCircleIcon />} isLoading={addBusy} isDisabled={addBusy || !newCluster.id || !newCluster.name || !newCluster.apiUrl || !newCluster.apiKey} onClick={addCluster}>{text.validateAdd}</Button>
          <Button variant="link" isDisabled={addBusy} onClick={() => setAddOpen(false)}>{text.cancel}</Button>
        </ModalFooter>
      </Modal>

      <Modal isOpen={Boolean(confirmDelete)} onClose={() => { setConfirmDelete(undefined); setDeleteText(''); }} variant="small">
        <ModalHeader title={text.removeTitle} titleIconVariant="warning" />
        <ModalBody>
          <Alert isInline variant="warning" title={text.removeWarning} />
          <p className="shutdown-copy">{text.removeDetail}</p>
          <label className="shutdown-label" htmlFor="delete-confirmation">{text.typeToConfirm} <strong>{confirmDelete?.id}</strong>:</label>
          <TextInput id="delete-confirmation" value={deleteText} onChange={(_event, value) => setDeleteText(value)} aria-label={text.typeToConfirm} />
        </ModalBody>
        <ModalFooter>
          <Button variant="danger" icon={<TrashIcon />} isDisabled={deleteText !== confirmDelete?.id} onClick={() => confirmDelete && removeCluster(confirmDelete)}>{text.removeAccess}</Button>
          <Button variant="link" onClick={() => { setConfirmDelete(undefined); setDeleteText(''); }}>{text.cancel}</Button>
        </ModalFooter>
      </Modal>
    </Page>
  );
}

function MetricCard({ label, value, icon, tone }: { label: string; value: string; icon: React.ReactNode; tone: string }) {
  return <Card className={`metric-card tone-${tone}`}><CardBody><div className="metric-icon">{icon}</div><div><span>{label}</span><strong>{value}</strong></div></CardBody></Card>;
}

function localizedIssue(issue: Issue, language: Language): Issue {
  if (language === 'de') return issue;
  let title = issue.title;
  let detail = issue.detail;
  const titleMap: Record<string, string> = {
    'Cluster nicht erreichbar': 'Cluster unreachable',
    'Cluster-Anmeldung abgelaufen': 'Cluster authentication expired',
    'Node ist nicht Ready': 'Node is not Ready',
    'Node ist cordoned': 'Node is cordoned',
    'CSR wartet auf Freigabe': 'CSR is awaiting approval'
  };
  title = titleMap[title] ?? title;
  if (title.startsWith('ClusterOperator ')) {
    title = title.replace('Nicht verfügbar', 'Unavailable');
  }
  const detailMap: Record<string, string> = {
    'Die API ist erreichbar, lehnt aber die im Kubeconfig gespeicherte Anmeldung ab. Bitte den Kontext auf dem Mac mit oc login erneuern.': 'The API is reachable but rejects the credentials stored in the kubeconfig. Renew the context on the Mac with oc login.',
    'Kubelet oder Node-Netzwerk prüfen.': 'Check the kubelet or node network.',
    'Neue Workloads können nicht eingeplant werden.': 'New workloads cannot be scheduled.',
    'Zertifikatsanfrage vor der Freigabe prüfen.': 'Review the certificate request before approving it.',
    'Operatorzustand prüfen.': 'Check the operator state.'
  };
  detail = detailMap[detail] ?? detail;
  return { ...issue, title, detail };
}

function localizedRepair(repair: Repair, language: Language): Repair {
  if (language === 'de') return repair;
  const titles: Record<string, string> = {
    'Node sicher entcordonen': 'Safely uncordon node',
    'CSR freigeben': 'Approve CSR'
  };
  const descriptions: Record<string, string> = {
    'MCO ist Done, CurrentConfig entspricht DesiredConfig und der Node ist Ready.': 'MCO is Done, CurrentConfig matches DesiredConfig, and the node is Ready.',
    'Gibt ausschließlich diese Zertifikatsanfrage frei.': 'Approves only this specific certificate request.'
  };
  return { ...repair, title: titles[repair.title] ?? repair.title, description: descriptions[repair.description] ?? repair.description };
}

function localizedAction(action: string, language: Language) {
  if (language === 'en') return action;
  return ({ analyze: 'Analyse', uncordon: 'Entcordonen', 'approve-csr': 'CSR freigeben', shutdown: 'Herunterfahren', 'cluster-add': 'Cluster hinzufügen', 'cluster-remove': 'Cluster entfernen' } as Record<string, string>)[action] ?? action;
}

function localizedResult(result: string, language: Language) {
  if (language === 'en') return result;
  return ({ success: 'erfolgreich', failed: 'fehlgeschlagen', started: 'gestartet', submitted: 'übermittelt' } as Record<string, string>)[result] ?? result;
}

function IssueRow({ issue, noDetails }: { issue: Issue; noDetails: string }) {
  const icon = issue.severity === 'danger' ? <ExclamationCircleIcon /> : issue.severity === 'warning' ? <ExclamationTriangleIcon /> : <CheckCircleIcon />;
  return <div className={`issue-row ${issue.severity}`}><div className="issue-icon">{icon}</div><div><strong>{issue.title}</strong>{issue.resource && <code>{issue.resource}</code>}<p>{issue.detail || noDetails}</p></div></div>;
}

