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

const statusMap = {
  healthy: { label: 'Healthy', color: 'green' as const, icon: <CheckCircleIcon /> },
  warning: { label: 'Warnung', color: 'orange' as const, icon: <ExclamationTriangleIcon /> },
  critical: { label: 'Kritisch', color: 'red' as const, icon: <ExclamationCircleIcon /> },
  unreachable: { label: 'Nicht erreichbar', color: 'grey' as const, icon: <ExclamationCircleIcon /> },
  authentication_required: { label: 'Anmeldung nötig', color: 'orange' as const, icon: <ShieldAltIcon /> }
};

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data as T;
}

export function App() {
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

  const analyze = useCallback(async (id: string) => {
    setBusy((value) => ({ ...value, [id]: true }));
    setMessage(undefined);
    try {
      const result = await api<Analysis>(`/api/clusters/${id}/analyze`, { method: 'POST' });
      setAnalyses((value) => ({ ...value, [id]: result }));
    } catch (error) {
      setMessage({ type: 'danger', text: error instanceof Error ? error.message : 'Analyse fehlgeschlagen' });
    } finally {
      setBusy((value) => ({ ...value, [id]: false }));
      refreshActivity();
    }
  }, [refreshActivity]);

  const remediateSafe = async (id: string) => {
    setBusy((value) => ({ ...value, [id]: true }));
    try {
      const result = await api<{ completed: Repair[] }>(`/api/clusters/${id}/remediate-safe`, { method: 'POST' });
      setMessage({ type: 'success', text: result.completed.length ? `${result.completed.length} sichere Reparatur(en) ausgeführt.` : 'Keine sichere automatische Reparatur erforderlich.' });
      await analyze(id);
    } catch (error) {
      setMessage({ type: 'danger', text: error instanceof Error ? error.message : 'Reparatur fehlgeschlagen' });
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
      setMessage({ type: 'success', text: `${repair.title} wurde ausgeführt.` });
      await analyze(repair.clusterId);
    } catch (error) {
      setMessage({ type: 'danger', text: error instanceof Error ? error.message : 'Reparatur fehlgeschlagen' });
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
      setMessage({ type: 'info', text: `${cluster.name} wird kontrolliert heruntergefahren. Der Cluster ist danach bis zum manuellen Start nicht erreichbar.` });
      await refreshActivity();
    } catch (error) {
      setMessage({ type: 'danger', text: error instanceof Error ? error.message : 'Herunterfahren fehlgeschlagen' });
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
      setMessage({ type: 'success', text: `${cluster.name} wurde geprüft und hinzugefügt.` });
      await analyze(cluster.id);
    } catch (error) {
      setMessage({ type: 'danger', text: error instanceof Error ? error.message : 'Cluster konnte nicht hinzugefügt werden' });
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
      setMessage({ type: 'success', text: `${cluster.name} wurde aus Cluster Doctor entfernt. Der OpenShift-Cluster wurde nicht verändert.` });
      await refreshActivity();
    } catch (error) {
      setMessage({ type: 'danger', text: error instanceof Error ? error.message : 'Cluster konnte nicht entfernt werden' });
    }
  };

  const current = analyses[selected];
  const degradedOperators = useMemo(() => current?.operators.filter((operator) => operator.status !== 'Available') ?? [], [current]);

  const header = (
    <Masthead>
      <MastheadMain>
        <MastheadToggle>
          <MenuToggle variant="plain" aria-label="Navigation ein-/ausblenden" onClick={() => setSidebarOpen(!sidebarOpen)} />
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
        <Button className="add-cluster-button" variant="secondary" icon={<PlusCircleIcon />} onClick={() => setAddOpen(true)}>Cluster hinzufügen</Button>
        <Divider />
        <div className="sidebar-note"><ShieldAltIcon /><span>Schreibzugriffe sind auf geprüfte Reparaturen beschränkt.</span></div>
      </PageSidebarBody>
    </PageSidebar>
  );

  return (
    <Page masthead={header} sidebar={sidebar} skipToContent={<SkipToContent href="#main-content">Zum Inhalt</SkipToContent>}>
      <PageSection id="main-content" className="hero-section">
        <Flex justifyContent={{ default: 'justifyContentSpaceBetween' }} alignItems={{ default: 'alignItemsCenter' }}>
          <FlexItem>
            <div className="eyebrow">OPENSHIFT FLEET OPERATIONS</div>
            <Title headingLevel="h1" size="2xl">Cluster health, ohne Blindflug.</Title>
            <Content component="p">Post-Restart-Checks, belastbare Diagnose und kontrollierte Reparaturen für deine Single-Node-Cluster.</Content>
          </FlexItem>
          <FlexItem><div className="hero-mark"><WrenchIcon /></div></FlexItem>
        </Flex>
      </PageSection>

      <PageSection className="content-section">
        {message && <Alert isInline variant={message.type} title={message.text} className="page-alert" actionClose={<Button variant="plain" onClick={() => setMessage(undefined)}>×</Button>} />}

        <Flex justifyContent={{ default: 'justifyContentSpaceBetween' }} alignItems={{ default: 'alignItemsCenter' }} className="section-toolbar">
          <FlexItem>
            <Title headingLevel="h2">{clusters.find((cluster) => cluster.id === selected)?.name ?? selected}</Title>
            <span className="subtle">{clusters.find((cluster) => cluster.id === selected)?.apiUrl || `Kontext: ${clusters.find((cluster) => cluster.id === selected)?.context ?? '—'}`}</span>
          </FlexItem>
          <FlexItem>
            <Flex>
              <FlexItem><Button variant="secondary" icon={<TrashIcon />} isDisabled={!selected || busy[selected]} onClick={() => {
                const cluster = clusters.find((item) => item.id === selected);
                if (cluster) { setDeleteText(''); setConfirmDelete(cluster); }
              }}>Entfernen</Button></FlexItem>
              <FlexItem><Button variant="danger" icon={<PowerOffIcon />} isDisabled={!selected || busy[selected]} onClick={() => {
                const cluster = clusters.find((item) => item.id === selected);
                if (cluster) { setShutdownText(''); setConfirmShutdown(cluster); }
              }}>Cluster stoppen</Button></FlexItem>
              <FlexItem><Button variant="secondary" icon={<WrenchIcon />} isDisabled={!selected || busy[selected]} onClick={() => remediateSafe(selected)}>Sichere Reparaturen</Button></FlexItem>
              <FlexItem><Button variant="primary" icon={busy[selected] ? <Spinner size="sm" /> : <SyncAltIcon />} isDisabled={!selected || busy[selected]} onClick={() => analyze(selected)}>Jetzt analysieren</Button></FlexItem>
            </Flex>
          </FlexItem>
        </Flex>

        {!current ? (
          <Card className="welcome-card"><CardBody>
            <EmptyState icon={SearchIcon} titleText="Bereit für den Cluster-Check" headingLevel="h2">
              <EmptyStateBody>{selected ? 'Die Analyse liest Nodes, ClusterOperators, Pods, MachineConfig und CSRs. Es werden dabei keine Änderungen vorgenommen.' : 'Füge zuerst einen OpenShift-Cluster über die linke Navigation hinzu.'}</EmptyStateBody>
              <Button variant="primary" onClick={() => selected ? analyze(selected) : setAddOpen(true)} isLoading={busy[selected]}>{selected ? 'Analyse starten' : 'Cluster hinzufügen'}</Button>
            </EmptyState>
          </CardBody></Card>
        ) : (
          <>
            <Gallery hasGutter minWidths={{ default: '240px' }} className="metric-grid">
              <GalleryItem><MetricCard label="Gesamtstatus" value={statusMap[current.status].label} icon={statusMap[current.status].icon} tone={current.status} /></GalleryItem>
              <GalleryItem><MetricCard label="Nodes" value={`${current.nodes.filter((n) => n.ready).length}/${current.nodes.length} Ready`} icon={<ServerIcon />} tone={current.nodes.every((n) => n.ready) ? 'healthy' : 'critical'} /></GalleryItem>
              <GalleryItem><MetricCard label="ClusterOperators" value={degradedOperators.length ? `${degradedOperators.length} auffällig` : 'Alle verfügbar'} icon={<ShieldAltIcon />} tone={degradedOperators.length ? 'warning' : 'healthy'} /></GalleryItem>
              <GalleryItem><MetricCard label="Workloads" value={`${current.summary.pendingPods ?? 0} Pending`} icon={<OutlinedClockIcon />} tone={(current.summary.pendingPods ?? 0) > 0 ? 'warning' : 'healthy'} /></GalleryItem>
            </Gallery>

            <div className="two-column">
              <Card>
                <CardHeader><CardTitle><ExclamationTriangleIcon /> Befunde <Badge isRead>{current.issues.length}</Badge></CardTitle></CardHeader>
                <CardBody className="flush-body">
                  {current.issues.length === 0 ? <div className="all-clear"><CheckCircleIcon /><div><strong>Keine Fehler erkannt</strong><span>Der Cluster zeigt in den geprüften Bereichen einen gesunden Zustand.</span></div></div> : current.issues.map((issue, index) => <IssueRow key={`${issue.resource}-${index}`} issue={issue} />)}
                </CardBody>
              </Card>

              <Card>
                <CardHeader><CardTitle><WrenchIcon /> Reparaturvorschläge <Badge isRead>{current.repairs.length}</Badge></CardTitle></CardHeader>
                <CardBody className="flush-body">
                  {current.repairs.length === 0 ? <div className="all-clear neutral"><ShieldAltIcon /><div><strong>Kein Eingriff nötig</strong><span>Es liegt aktuell keine allowgelistete Reparatur vor.</span></div></div> : current.repairs.map((repair) => (
                    <div className="repair-row" key={repair.id}>
                      <div><Flex><FlexItem><strong>{repair.title}</strong></FlexItem><FlexItem><Label color={repair.risk === 'low' ? 'green' : 'orange'} isCompact>{repair.risk === 'low' ? 'Niedriges Risiko' : 'Bestätigung nötig'}</Label></FlexItem></Flex><p>{repair.description}</p></div>
                      <Button variant={repair.automatic ? 'secondary' : 'danger'} size="sm" onClick={() => repair.automatic ? executeRepair(repair) : setConfirmRepair(repair)}>Ausführen</Button>
                    </div>
                  ))}
                </CardBody>
              </Card>
            </div>

            <Card className="operator-card">
              <CardHeader><CardTitle>ClusterOperators</CardTitle><span className="subtle">Analyse in {current.durationMs} ms · {new Date(current.checkedAt).toLocaleString('de-AT')}</span></CardHeader>
              <CardBody>
                <div className="operator-cloud">{current.operators.map((operator) => <Label key={operator.name} color={operator.status === 'Available' ? 'green' : operator.status === 'Degraded' ? 'red' : 'orange'} isCompact icon={operator.status === 'Available' ? <CheckCircleIcon /> : <ExclamationTriangleIcon />}>{operator.name}</Label>)}</div>
              </CardBody>
            </Card>
          </>
        )}

        <Card className="activity-card">
          <CardHeader><CardTitle><HistoryIcon /> Letzte Aktivitäten</CardTitle><Button variant="link" isInline onClick={refreshActivity}>Aktualisieren</Button></CardHeader>
          <CardBody>
            <Table aria-label="Aktivitätsprotokoll" variant="compact">
              <Thead><Tr><Th>Zeit</Th><Th>Cluster</Th><Th>Aktion</Th><Th>Ziel</Th><Th>Ergebnis</Th></Tr></Thead>
              <Tbody>{activity.slice(0, 10).map((event, index) => <Tr key={`${event.at}-${index}`}><Td>{new Date(event.at).toLocaleTimeString('de-AT')}</Td><Td>{event.clusterId}</Td><Td>{event.action}</Td><Td>{event.target || '—'}</Td><Td><Label color={event.result === 'success' ? 'green' : 'red'} isCompact>{event.result}</Label></Td></Tr>)}</Tbody>
            </Table>
            {!activity.length && <div className="empty-table">Noch keine Aktivitäten in dieser Laufzeit.</div>}
          </CardBody>
        </Card>
      </PageSection>

      <Modal isOpen={Boolean(confirmRepair)} onClose={() => setConfirmRepair(undefined)} variant="small">
        <ModalHeader title="Reparatur bestätigen" titleIconVariant="warning" />
        <ModalBody><p><strong>{confirmRepair?.title}</strong></p><p>{confirmRepair?.description}</p><Alert isInline variant="warning" isPlain title="Diese Aktion verändert den Clusterzustand und wird im Audit-Log protokolliert." /></ModalBody>
        <ModalFooter><Button variant="danger" onClick={() => confirmRepair && executeRepair(confirmRepair)}>Bestätigen und ausführen</Button><Button variant="link" onClick={() => setConfirmRepair(undefined)}>Abbrechen</Button></ModalFooter>
      </Modal>

      <Modal isOpen={Boolean(confirmShutdown)} onClose={() => { setConfirmShutdown(undefined); setShutdownText(''); }} variant="small">
        <ModalHeader title="Cluster wirklich stoppen?" titleIconVariant="danger" />
        <ModalBody>
          <Alert isInline variant="danger" title="Diese Aktion fährt den einzigen Node vollständig herunter." />
          <p className="shutdown-copy">Der Cluster ist anschließend nicht mehr per API erreichbar und muss am Gerät oder über dessen Out-of-Band-Management wieder gestartet werden.</p>
          <label className="shutdown-label" htmlFor="shutdown-confirmation">Zur Bestätigung <strong>{confirmShutdown?.id}</strong> eingeben:</label>
          <TextInput id="shutdown-confirmation" value={shutdownText} onChange={(_event, value) => setShutdownText(value)} aria-label="Cluster-ID zur Bestätigung" />
        </ModalBody>
        <ModalFooter>
          <Button variant="danger" icon={<PowerOffIcon />} isDisabled={shutdownText !== confirmShutdown?.id} onClick={() => confirmShutdown && shutdownCluster(confirmShutdown)}>Jetzt herunterfahren</Button>
          <Button variant="link" onClick={() => { setConfirmShutdown(undefined); setShutdownText(''); }}>Abbrechen</Button>
        </ModalFooter>
      </Modal>

      <Modal isOpen={addOpen} onClose={() => !addBusy && setAddOpen(false)} variant="medium">
        <ModalHeader title="OpenShift-Cluster hinzufügen" titleIconVariant="info" />
        <ModalBody>
          <p className="modal-intro">Der API-Key wird zuerst gegen den Cluster geprüft und anschließend nur im lokalen Podman-Datenträger gespeichert.</p>
          <div className="cluster-form">
            <label htmlFor="cluster-name">Anzeigename</label>
            <TextInput id="cluster-name" value={newCluster.name} onChange={(_event, value) => setNewCluster((item) => ({ ...item, name: value }))} placeholder="Produktions-SNO" />
            <label htmlFor="cluster-id">Cluster-ID</label>
            <TextInput id="cluster-id" value={newCluster.id} onChange={(_event, value) => setNewCluster((item) => ({ ...item, id: value.toLowerCase().replace(/[^a-z0-9-]/g, '') }))} placeholder="production-sno" />
            <small>Kleinbuchstaben, Zahlen und Bindestriche; dient auch als Bestätigungstext.</small>
            <label htmlFor="cluster-api-url">API-URL</label>
            <TextInput id="cluster-api-url" value={newCluster.apiUrl} onChange={(_event, value) => setNewCluster((item) => ({ ...item, apiUrl: value }))} placeholder="https://api.cluster.example.com:6443" />
            <label htmlFor="cluster-api-key">API-Key / Bearer-Token</label>
            <TextInput id="cluster-api-key" type="password" value={newCluster.apiKey} onChange={(_event, value) => setNewCluster((item) => ({ ...item, apiKey: value }))} autoComplete="off" />
            <Checkbox id="cluster-insecure" label="TLS-Zertifikat nicht prüfen (nur für interne Testcluster)" isChecked={newCluster.insecureSkipTls} onChange={(_event, checked) => setNewCluster((item) => ({ ...item, insecureSkipTls: checked }))} />
          </div>
        </ModalBody>
        <ModalFooter>
          <Button variant="primary" icon={<PlusCircleIcon />} isLoading={addBusy} isDisabled={addBusy || !newCluster.id || !newCluster.name || !newCluster.apiUrl || !newCluster.apiKey} onClick={addCluster}>Prüfen und hinzufügen</Button>
          <Button variant="link" isDisabled={addBusy} onClick={() => setAddOpen(false)}>Abbrechen</Button>
        </ModalFooter>
      </Modal>

      <Modal isOpen={Boolean(confirmDelete)} onClose={() => { setConfirmDelete(undefined); setDeleteText(''); }} variant="small">
        <ModalHeader title="Cluster aus Cluster Doctor entfernen?" titleIconVariant="warning" />
        <ModalBody>
          <Alert isInline variant="warning" title="Der OpenShift-Cluster selbst wird nicht gelöscht oder verändert." />
          <p className="shutdown-copy">Der lokale Eintrag und ein in Cluster Doctor gespeicherter API-Key werden dauerhaft entfernt.</p>
          <label className="shutdown-label" htmlFor="delete-confirmation">Zur Bestätigung <strong>{confirmDelete?.id}</strong> eingeben:</label>
          <TextInput id="delete-confirmation" value={deleteText} onChange={(_event, value) => setDeleteText(value)} aria-label="Cluster-ID zur Löschbestätigung" />
        </ModalBody>
        <ModalFooter>
          <Button variant="danger" icon={<TrashIcon />} isDisabled={deleteText !== confirmDelete?.id} onClick={() => confirmDelete && removeCluster(confirmDelete)}>Zugang entfernen</Button>
          <Button variant="link" onClick={() => { setConfirmDelete(undefined); setDeleteText(''); }}>Abbrechen</Button>
        </ModalFooter>
      </Modal>
    </Page>
  );
}

function MetricCard({ label, value, icon, tone }: { label: string; value: string; icon: React.ReactNode; tone: string }) {
  return <Card className={`metric-card tone-${tone}`}><CardBody><div className="metric-icon">{icon}</div><div><span>{label}</span><strong>{value}</strong></div></CardBody></Card>;
}

function IssueRow({ issue }: { issue: Issue }) {
  const icon = issue.severity === 'danger' ? <ExclamationCircleIcon /> : issue.severity === 'warning' ? <ExclamationTriangleIcon /> : <CheckCircleIcon />;
  return <div className={`issue-row ${issue.severity}`}><div className="issue-icon">{icon}</div><div><strong>{issue.title}</strong>{issue.resource && <code>{issue.resource}</code>}<p>{issue.detail || 'Keine weiteren Details verfügbar.'}</p></div></div>;
}

