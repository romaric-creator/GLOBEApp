import { useState, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Table, Button, Modal, Form, Select, InputNumber, DatePicker, Input, Tag, Space, App, Popconfirm, TimePicker, Row, Col, Empty, Descriptions, Divider, Spin, Dropdown } from 'antd';
import { PlusOutlined, LoginOutlined, LogoutOutlined, UserAddOutlined, PrinterOutlined, CreditCardOutlined, EyeOutlined, DownloadOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { exportToExcel, exportToPDF } from '../../utils/export';
import { hotelApi } from '../../api/hotel';
import { ticketsApi } from '../../api/caisse';
import { clientsApi } from '../../api/clients';
import type { Client } from '../../api/clients';
import type { Reservation, Chambre, TypeReservation } from '../../api/hotel';
import { getErrorMessage } from '../../api/errors';
import { useMsg } from '../../hooks/useMsg';

const MOYEN_LABELS: Record<string, string> = {
  ESPECES: 'Especes',
  CARTE: 'Carte',
  VIREMENT: 'Virement',
  CHEQUE: 'Cheque',
  MOBILE_MONEY: 'Mobile Money',
};

const STATUT_COLORS: Record<string, string> = {
  EN_ATTENTE: 'orange',
  CONFIRMEE: 'gold',
  EN_COURS: 'green',
  TERMINEE: 'default',
  ANNULEE: 'red',
};

const TYPE_COLORS: Record<TypeReservation, string> = {
  NUIT: 'blue',
  SIESTE: 'purple',
  SIESTE_PROLONGEE: 'cyan',
};

const TYPE_LABELS: Record<TypeReservation, string> = {
  NUIT: 'Nuitee',
  SIESTE: 'Sieste',
  SIESTE_PROLONGEE: 'Sieste Prolongee',
};

export default function ReservationsTab() {
  const { message, modal } = App.useApp();
  const { err } = useMsg();
  const queryClient = useQueryClient();
  const [expressModalOpen, setExpressModalOpen] = useState(false);
  const [newClientOpen, setNewClientOpen] = useState(false);
  const [paiementsModalOpen, setPaiementsModalOpen] = useState(false);
  const [selectedReservationId, setSelectedReservationId] = useState<string | null>(null);
  const [expressType, setExpressType] = useState<TypeReservation>('NUIT');
  const [expressMaxPersonnes, setExpressMaxPersonnes] = useState<number | null>(null);
  const [expressForm] = Form.useForm();
  const [clientForm] = Form.useForm();
  const checkoutTargetRef = useRef<string | null>(null);

  const { data: reservations, isLoading } = useQuery({
    queryKey: ['reservations'],
    queryFn: () => hotelApi.getReservations(),
    refetchInterval: 30_000,
  });

  const { data: factureData, isLoading: factureLoading } = useQuery({
    queryKey: ['reservation-facture', selectedReservationId],
    queryFn: () => hotelApi.getReservationFacture(selectedReservationId!),
    enabled: !!selectedReservationId && paiementsModalOpen,
  });

  const { data: chambres } = useQuery({
    queryKey: ['chambres'],
    queryFn: hotelApi.getChambres,
  });

  const { data: clients } = useQuery({
    queryKey: ['clients'],
    queryFn: () => clientsApi.findAll().then((r) => r.data),
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['reservations'] });
    queryClient.invalidateQueries({ queryKey: ['chambres'] });
    queryClient.invalidateQueries({ queryKey: ['hotel-stats'] });
  };

  const onError = (e: unknown) => err(e);

  const confirmerMutation = useMutation({
    mutationFn: hotelApi.confirmerReservation,
    onSuccess: () => { message.success('Reservation confirmee'); invalidateAll(); },
    onError,
  });

  const annulerMutation = useMutation({
    mutationFn: hotelApi.annulerReservation,
    onSuccess: () => { message.success('Reservation annulee'); invalidateAll(); },
    onError,
  });

  const checkInMutation = useMutation({
    mutationFn: hotelApi.checkIn,
    onSuccess: () => { message.success('Check-in effectue'); invalidateAll(); },
    onError,
  });

  const checkOutMutation = useMutation({
    mutationFn: (id: string) => hotelApi.checkOut(id),
    onSuccess: () => { message.success('Check-out effectue'); invalidateAll(); },
    onError: (apiErr: unknown) => {
      const errMsg = getErrorMessage(apiErr);
      if (errMsg.toLowerCase().includes('impay') && checkoutTargetRef.current) {
        const targetId = checkoutTargetRef.current;
        modal.confirm({
          title: 'Solde impaye',
          content: `${errMsg}. Voulez-vous forcer le check-out ?`,
          okText: 'Forcer le depart',
          okButtonProps: { danger: true },
          cancelText: 'Annuler',
          onOk: () =>
            hotelApi.checkOut(targetId, true)
              .then(() => { message.success('Check-out force effectue'); invalidateAll(); })
              .catch(() => err('Erreur lors du check-out force')),
        });
      } else {
        err(errMsg);
      }
    },
  });

  const checkinExpressMutation = useMutation({
    mutationFn: hotelApi.checkinExpress,
    onSuccess: () => {
      message.success('Check-in express effectue — client en séjour');
      setExpressModalOpen(false);
      expressForm.resetFields();
      setExpressType('NUIT');
      setExpressMaxPersonnes(null);
      invalidateAll();
    },
    onError: (e: unknown) => err(e),
  });

  const createClientMutation = useMutation({
    mutationFn: clientsApi.create,
    onSuccess: (res) => {
      message.success('Client cree');
      queryClient.invalidateQueries({ queryKey: ['clients'] });
      expressForm.setFieldValue('expressClientId', res.data.id);
      setNewClientOpen(false);
      setExpressModalOpen(true);
      clientForm.resetFields();
    },
    onError: (e: unknown) => err(e),
  });

  const chambresDisponibles = chambres?.filter((c: Chambre) => c.statut === 'DISPONIBLE') || [];

  const getPrixLabel = (c: Chambre): string => {
    if (expressType === 'SIESTE' && c.prixSieste) return `${Number(c.prixSieste).toLocaleString()} FCFA/sieste`;
    if (expressType === 'SIESTE_PROLONGEE' && c.prixJournee) return `${Number(c.prixJournee).toLocaleString()} FCFA/sieste prolongee`;
    return `${Number(c.prixNuit).toLocaleString()} FCFA/nuit`;
  };

  const columns = [
    {
      title: 'Type',
      dataIndex: 'typeReservation',
      key: 'type',
      width: 85,
      render: (t: TypeReservation) => (
        <Tag color={TYPE_COLORS[t] ?? 'blue'}>{TYPE_LABELS[t] ?? t}</Tag>
      ),
    },
    {
      title: 'Chambre',
      key: 'chambre',
      width: 110,
      render: (_: unknown, r: Reservation) => `${r.chambre.numero} (${r.chambre.type})`,
    },
    {
      title: 'Client',
      key: 'client',
      render: (_: unknown, r: Reservation) => `${r.client.nom} ${r.client.prenom}`,
    },
    {
      title: 'Arrivee',
      key: 'arrivee',
      width: 120,
      render: (_: unknown, r: Reservation) => (
        <div>
          <div>{new Date(r.dateArrivee).toLocaleDateString('fr-FR')}</div>
          {r.heureArrivee && <div className="text-xs text-slate-400">{r.heureArrivee}</div>}
        </div>
      ),
    },
    {
      title: 'Depart',
      key: 'depart',
      width: 120,
      render: (_: unknown, r: Reservation) => (
        <div>
          <div>{new Date(r.dateDepart).toLocaleDateString('fr-FR')}</div>
          {r.heureDepart && <div className="text-xs text-slate-400">{r.heureDepart}</div>}
        </div>
      ),
    },
    { title: 'Pers.', dataIndex: 'nbPersonnes', key: 'pers', width: 60 },
    {
      title: 'Montant',
      dataIndex: 'montantTotal',
      key: 'montant',
      width: 130,
      render: (m: number) => `${Number(m).toLocaleString()} FCFA`,
    },
    {
      title: 'Statut',
      dataIndex: 'statut',
      key: 'statut',
      width: 110,
      render: (s: string) => <Tag color={STATUT_COLORS[s]}>{s.replace('_', ' ')}</Tag>,
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 200,
      render: (_: unknown, r: Reservation) => (
        <Space size="small">
          {r.statut === 'EN_ATTENTE' && (
            <>
              <Popconfirm title="Confirmer cette reservation ?" onConfirm={() => confirmerMutation.mutate(r.id)} okText="Confirmer" cancelText="Non">
                <Button size="small" type="primary">Confirmer</Button>
              </Popconfirm>
              <Popconfirm title="Annuler cette reservation ?" onConfirm={() => annulerMutation.mutate(r.id)} okButtonProps={{ danger: true }} okText="Annuler" cancelText="Non">
                <Button size="small" danger>Annuler</Button>
              </Popconfirm>
            </>
          )}
          {r.statut === 'CONFIRMEE' && (
            <>
              <Popconfirm title="Effectuer le check-in ?" onConfirm={() => checkInMutation.mutate(r.id)} okText="Check-in" cancelText="Non">
                <Button size="small" icon={<LoginOutlined />}>Check-in</Button>
              </Popconfirm>
              <Popconfirm title="Annuler cette reservation ?" onConfirm={() => annulerMutation.mutate(r.id)} okButtonProps={{ danger: true }} okText="Annuler" cancelText="Non">
                <Button size="small" danger>Annuler</Button>
              </Popconfirm>
            </>
          )}
          {r.statut === 'EN_COURS' && (
            <Popconfirm
              title="Effectuer le check-out ?"
              description="Le sejour sera cloture et la facture generee."
              onConfirm={() => { checkoutTargetRef.current = r.id; checkOutMutation.mutate(r.id); }}
              okText="Check-out"
              cancelText="Non"
            >
              <Button size="small" icon={<LogoutOutlined />} type="primary">Check-out</Button>
            </Popconfirm>
          )}
          {(r.statut === 'EN_COURS' || r.statut === 'CONFIRMEE' || r.statut === 'TERMINEE') && (
            <>
              <Button
                size="small"
                icon={<PrinterOutlined />}
                onClick={async () => {
                  try { await ticketsApi.imprimerReservation(r.id); message.success('Ticket envoyé'); }
                  catch { message.error("Erreur lors de l'impression"); }
                }}
              >
                Ticket
              </Button>
              <Button
                size="small"
                icon={<EyeOutlined />}
                onClick={async () => {
                  try { await ticketsApi.apercevoirReservation(r.id); }
                  catch { message.error("Erreur apercu"); }
                }}
              />
            </>
          )}
          {(r.statut === 'EN_COURS' || r.statut === 'TERMINEE') && (
            <Button
              size="small"
              icon={<CreditCardOutlined />}
              onClick={() => { setSelectedReservationId(r.id); setPaiementsModalOpen(true); }}
            >
              Paiements
            </Button>
          )}
        </Space>
      ),
    },
  ];

  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <Button type="primary" icon={<PlusOutlined />} onClick={() => setExpressModalOpen(true)}>
          Nouvelle reservation
        </Button>
        <Dropdown menu={{
          items: [
            {
              key: 'excel',
              label: 'Exporter Excel',
              onClick: () => exportToExcel(
                (reservations || []).map((r) => ({
                  Type: TYPE_LABELS[r.typeReservation as TypeReservation] ?? r.typeReservation,
                  Chambre: `${r.chambre.numero} (${r.chambre.type})`,
                  Client: `${r.client.nom} ${r.client.prenom}`,
                  'Date arrivee': new Date(r.dateArrivee).toLocaleDateString('fr-FR'),
                  'Date depart': new Date(r.dateDepart).toLocaleDateString('fr-FR'),
                  Personnes: r.nbPersonnes,
                  'Montant (FCFA)': Number(r.montantTotal),
                  Statut: r.statut.replace('_', ' '),
                })),
                'reservations-hotel',
                'Reservations Hotel',
              ),
            },
            {
              key: 'pdf',
              label: 'Exporter PDF',
              onClick: () => exportToPDF(
                [
                  { header: 'Type', dataKey: 'type' },
                  { header: 'Chambre', dataKey: 'chambre' },
                  { header: 'Client', dataKey: 'client' },
                  { header: 'Arrivee', dataKey: 'arrivee' },
                  { header: 'Depart', dataKey: 'depart' },
                  { header: 'Montant', dataKey: 'montant' },
                  { header: 'Statut', dataKey: 'statut' },
                ],
                (reservations || []).map((r) => ({
                  type: TYPE_LABELS[r.typeReservation as TypeReservation] ?? r.typeReservation,
                  chambre: `${r.chambre.numero} (${r.chambre.type})`,
                  client: `${r.client.nom} ${r.client.prenom}`,
                  arrivee: new Date(r.dateArrivee).toLocaleDateString('fr-FR'),
                  depart: new Date(r.dateDepart).toLocaleDateString('fr-FR'),
                  montant: `${Number(r.montantTotal).toLocaleString()} FCFA`,
                  statut: r.statut.replace('_', ' '),
                })) as Record<string, unknown>[],
                'reservations-hotel',
                'Liste des reservations Hotel',
              ),
            },
          ],
        }}>
          <Button icon={<DownloadOutlined />}>Exporter</Button>
        </Dropdown>
      </div>

      <Table dataSource={reservations || []} columns={columns} rowKey="id" loading={isLoading} size="small" />

      {/* ── Modal Nouvelle réservation ─────────────────────────────────────── */}
      <Modal
        title="Nouvelle reservation"
        open={expressModalOpen}
        onCancel={() => { setExpressModalOpen(false); expressForm.resetFields(); setExpressType('NUIT'); setExpressMaxPersonnes(null); }}
        onOk={() => expressForm.submit()}
        confirmLoading={checkinExpressMutation.isPending}
        okText="Enregistrer"
        width={560}
      >
        <Form
          form={expressForm}
          layout="vertical"
          onFinish={(values) => {
            const dateArrivee = values.expressDate.format('YYYY-MM-DD');
            checkinExpressMutation.mutate({
              chambreId: values.expressChambreId,
              clientId: values.expressClientId,
              typeReservation: expressType,
              dateArrivee,
              nbPersonnes: values.expressNbPersonnes,
              nbNuits: expressType === 'NUIT' ? (values.expressNbNuits ?? 1) : undefined,
              heureArrivee: values.expressHeureArrivee?.format('HH:mm') || undefined,
              heureDepart: expressType === 'SIESTE' ? values.expressHeureDepart?.format('HH:mm') || undefined : undefined,
              notes: values.expressNotes || undefined,
              montantPaye: values.montantPaye || 0,
              moyenPaiement: values.moyenPaiement || 'ESPECES',
            });
          }}
        >
          <Form.Item name="expressTypeReservation" label="Type de sejour" initialValue="NUIT">
            <Select
              options={[
                { value: 'NUIT', label: 'Nuitée (départ lendemain 12h)' },
                { value: 'SIESTE', label: 'Sieste (heures libres)' },
                { value: 'SIESTE_PROLONGEE', label: 'Sieste prolongée (22h → +8h)' },
              ]}
              onChange={(val: TypeReservation) => {
                setExpressType(val);
                expressForm.setFieldValue('expressChambreId', undefined);
                setExpressMaxPersonnes(null);
              }}
            />
          </Form.Item>

          <Form.Item name="expressChambreId" label="Chambre" rules={[{ required: true }]}>
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="Choisir une chambre disponible"
              options={chambresDisponibles
                .filter((c: Chambre) => {
                  if (expressType === 'SIESTE') return c.prixSieste != null;
                  if (expressType === 'SIESTE_PROLONGEE') return c.prixJournee != null;
                  return true;
                })
                .map((c: Chambre) => ({
                  value: c.id,
                  label: `${c.numero} - ${c.type} (${c.capacite} pers.) — ${getPrixLabel(c)}`,
                }))}
              onChange={(val) => {
                const ch = chambresDisponibles.find((c: Chambre) => c.id === val);
                if (ch) setExpressMaxPersonnes(ch.capacite);
              }}
            />
          </Form.Item>

          <Form.Item name="expressClientId" label="Client" rules={[{ required: true, message: 'Client requis' }]}>
            <Select
              showSearch
              optionFilterProp="label"
              placeholder="Rechercher un client..."
              options={(clients || []).map((c: Client) => ({
                value: c.id,
                label: `${c.nom}${c.prenom ? ' ' + c.prenom : ''}`,
              }))}
            />
          </Form.Item>

          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="expressDate" label="Date d'arrivée" rules={[{ required: true }]}>
                <DatePicker className="w-full" />
              </Form.Item>
            </Col>
            <Col span={12}>
              {expressType === 'NUIT' ? (
                <Form.Item name="expressNbNuits" label="Nuits" initialValue={1} rules={[{ required: true }]}>
                  <InputNumber min={1} max={30} className="w-full" />
                </Form.Item>
              ) : (
                <Form.Item name="expressHeureArrivee" label="Heure arrivée" rules={[{ required: true }]}>
                  <TimePicker format="HH:mm" className="w-full" minuteStep={15} />
                </Form.Item>
              )}
            </Col>
          </Row>

          {expressType === 'SIESTE' && (
            <Form.Item name="expressHeureDepart" label="Heure départ" rules={[{ required: true }]}>
              <TimePicker format="HH:mm" className="w-full" minuteStep={15} />
            </Form.Item>
          )}

          <Form.Item
            name="expressNbPersonnes"
            label={expressMaxPersonnes ? `Nb personnes (max ${expressMaxPersonnes})` : 'Nb personnes'}
            initialValue={1}
            rules={[{ required: true }]}
          >
            <InputNumber min={1} max={expressMaxPersonnes ?? undefined} className="w-full" />
          </Form.Item>

          <Divider orientation="left" style={{ fontSize: 13, color: '#52c41a' }}>Paiement à l'enregistrement</Divider>

          <Row gutter={12}>
            <Col span={12}>
              <Form.Item name="montantPaye" label="Montant encaissé (FCFA)" initialValue={0}>
                <InputNumber min={0} className="w-full" formatter={(v) => `${v}`.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item name="moyenPaiement" label="Moyen de paiement" initialValue="ESPECES">
                <Select options={[
                  { value: 'ESPECES', label: 'Espèces' },
                  { value: 'MOBILE_MONEY', label: 'Mobile Money (OM / MoMo)' },
                  { value: 'CARTE', label: 'Carte' },
                  { value: 'VIREMENT', label: 'Virement' },
                ]} />
              </Form.Item>
            </Col>
          </Row>

          <Form.Item name="expressNotes" label="Notes">
            <Input.TextArea rows={2} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="Nouveau client"
        open={newClientOpen}
        onCancel={() => { setNewClientOpen(false); setExpressModalOpen(true); clientForm.resetFields(); }}
        onOk={() => clientForm.submit()}
        confirmLoading={createClientMutation.isPending}
        width={400}
        okText="Creer"
      >
        <Form form={clientForm} layout="vertical" onFinish={(values) => createClientMutation.mutate(values)}>
          <Form.Item name="nom" label="Nom" rules={[{ required: true }]}>
            <Input />
          </Form.Item>
          <Form.Item name="prenom" label="Prenom">
            <Input />
          </Form.Item>
          <Form.Item name="telephone" label="Telephone">
            <Input />
          </Form.Item>
          <Form.Item name="email" label="Email">
            <Input type="email" />
          </Form.Item>
          <Form.Item name="type" label="Type" initialValue="PARTICULIER">
            <Select options={[
              { value: 'PARTICULIER', label: 'Particulier' },
              { value: 'PROFESSIONNEL', label: 'Professionnel' },
            ]} />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal paiements en tranches */}
      <Modal
        title="Paiements de la reservation"
        open={paiementsModalOpen}
        onCancel={() => { setPaiementsModalOpen(false); setSelectedReservationId(null); }}
        footer={null}
        width={560}
      >
        {factureLoading ? (
          <div className="flex justify-center py-8"><Spin /></div>
        ) : !factureData ? (
          <p className="text-slate-400 text-center py-6">Aucune facture generee pour cette reservation.</p>
        ) : (
          <>
            <Descriptions size="small" column={2} className="mb-4">
              <Descriptions.Item label="Facture n°">{factureData.numero}</Descriptions.Item>
              <Descriptions.Item label="Statut">
                <Tag color={factureData.payee ? 'green' : 'orange'}>
                  {factureData.payee ? 'Reglee' : 'En attente'}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="Total">{Number(factureData.total).toLocaleString()} FCFA</Descriptions.Item>
              <Descriptions.Item label="Paye">{Number(factureData.montantPaye).toLocaleString()} FCFA</Descriptions.Item>
              <Descriptions.Item label="Reste" span={2}>
                <span className={Number(factureData.reste) > 0 ? 'text-red-500 font-semibold' : 'text-green-600 font-semibold'}>
                  {Number(factureData.reste).toLocaleString()} FCFA
                </span>
              </Descriptions.Item>
            </Descriptions>

            {factureData.paiement && (
              <>
                <Divider titlePlacement="left" plain>Paiement unique</Divider>
                <Descriptions size="small" column={2}>
                  <Descriptions.Item label="Montant">{Number(factureData.paiement.montant).toLocaleString()} FCFA</Descriptions.Item>
                  <Descriptions.Item label="Moyen">{MOYEN_LABELS[factureData.paiement.moyen] ?? factureData.paiement.moyen}</Descriptions.Item>
                  <Descriptions.Item label="Date">{new Date(factureData.paiement.createdAt).toLocaleDateString('fr-FR')}</Descriptions.Item>
                </Descriptions>
              </>
            )}

            {factureData.tranches && factureData.tranches.length > 0 && (
              <>
                <Divider titlePlacement="left" plain>Paiements par tranches ({factureData.tranches.length})</Divider>
                <Table
                  size="small"
                  pagination={false}
                  dataSource={factureData.tranches}
                  rowKey="id"
                  columns={[
                    {
                      title: 'Date',
                      dataIndex: 'createdAt',
                      width: 100,
                      render: (d: string) => new Date(d).toLocaleDateString('fr-FR'),
                    },
                    {
                      title: 'Montant',
                      dataIndex: 'montant',
                      render: (m: number) => `${Number(m).toLocaleString()} FCFA`,
                    },
                    {
                      title: 'Moyen',
                      dataIndex: 'moyen',
                      render: (m: string) => MOYEN_LABELS[m] ?? m,
                    },
                    { title: 'Ref', dataIndex: 'reference', width: 120 },
                    { title: 'Notes', dataIndex: 'notes', render: (n: string | null) => n ?? '-' },
                  ]}
                  summary={(rows) => {
                    const total = rows.reduce((s, r) => s + Number(r.montant), 0);
                    return (
                      <Table.Summary.Row>
                        <Table.Summary.Cell index={0}><span className="font-medium">Total tranches</span></Table.Summary.Cell>
                        <Table.Summary.Cell index={1}><span className="font-semibold">{total.toLocaleString()} FCFA</span></Table.Summary.Cell>
                        <Table.Summary.Cell index={2} colSpan={3} />
                      </Table.Summary.Row>
                    );
                  }}
                />
              </>
            )}

            {!factureData.paiement && (!factureData.tranches || factureData.tranches.length === 0) && (
              <p className="text-slate-400 text-center py-4">Aucun paiement enregistre.</p>
            )}
          </>
        )}
      </Modal>
    </>
  );
}
