import auth from '@react-native-firebase/auth';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Button, Text, TextInput, View } from 'react-native';
import { useAppText, useSupportLabel } from './AppLanguage';

type Ticket = {
  id: string;
  module: string;
  issue_code: string;
  status: 'received' | 'in_progress';
  user_remark?: string | null;
};

type Props = {
  apiBaseUrl: string;
  onBack: () => void;
};

export default function SupportInbox({ apiBaseUrl, onBack }: Props) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [resolutionById, setResolutionById] = useState<Record<string, string>>({});
  const [refresh, setRefresh] = useState(0);
  const seenIds = useRef<Set<string> | null>(null);
  const t = useAppText();
  const supportLabel = useSupportLabel();

  useEffect(() => {
    let active = true;
    let fetching = false;

    async function loadInbox() {
      if (fetching || AppState.currentState === 'background') return;
      fetching = true;

      try {
        const user = auth().currentUser;
        if (!user) throw new Error('Please sign in again.');

        const token = await user.getIdToken();
        const response = await fetch(`${apiBaseUrl}/api/support/inbox`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (response.status === 403) {
          throw new Error('Support engineer access is required.');
        }
        if (!response.ok) throw new Error('Could not load the inbox.');

        const data = await response.json();
        if (!active) return;

        const rows: Ticket[] = data.requests;
        const previous = seenIds.current;
        const newTickets = previous
          ? rows.filter((row) => row.status === 'received' && !previous.has(row.id))
          : [];

        seenIds.current = new Set(rows.map((row) => row.id));
        setTickets(rows);
        setError('');

        if (newTickets.length === 1) {
          Alert.alert('New support request', `Request #${newTickets[0].id} is waiting.`);
        } else if (newTickets.length > 1) {
          Alert.alert('New support requests', `${newTickets.length} requests are waiting.`);
        }
      } catch (err) {
        if (active) {
          setTickets([]);
          setError(err instanceof Error ? err.message : 'Could not load the inbox.');
        }
      } finally {
        fetching = false;
        if (active) setLoading(false);
      }
    }

    void loadInbox();
    const timer = setInterval(() => { void loadInbox(); }, 10000);

    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [apiBaseUrl, refresh]);

  async function updateTicket(id: string, action: 'take' | 'complete') {
    if (busyId) return;
    const resolution = (resolutionById[id] ?? '').trim();

if (action === 'complete' && !resolution) {
  Alert.alert('Resolution required', 'Explain how you resolved this request.');
  return;
}
    setBusyId(id);

    try {
      const user = auth().currentUser;
      if (!user) throw new Error('Please sign in again.');

      const token = await user.getIdToken();
      const response = await fetch(`${apiBaseUrl}/api/support/inbox/${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(
  action === 'complete'
    ? { action, resolution_remark: resolution }
    : { action }
),
      });

      if (!response.ok) {
        throw new Error(
          response.status === 409
            ? 'This request has already changed. The inbox will refresh.'
            : 'Could not update this request.'
        );
      }
    } catch (err) {
      Alert.alert('Support inbox', err instanceof Error ? err.message : 'Please retry.');
    } finally {
      setBusyId(null);
      setRefresh((value) => value + 1);
    }
  }

  return (
    <View style={{ padding: 16, gap: 12, backgroundColor: 'white' }}>
      <Button title="Back to home" onPress={onBack} />
      <Text style={{ fontSize: 24, fontWeight: '600' }}>{t('supportInbox')}</Text>

      {loading && <Text>Loading requests…</Text>}
      {!!error && <Text>{error}</Text>}
      {!loading && !error && tickets.length === 0 && (
        <Text>No requests are waiting or assigned to you.</Text>
      )}

      {tickets.map((ticket) => (
        <View key={ticket.id} style={{ paddingVertical: 10, gap: 6 }}>
          <Text style={{ fontWeight: '700' }}>Request #{ticket.id}</Text>
          <Text>{ticket.module.replace(/_/g, ' ')} · {ticket.issue_code.replace(/_/g, ' ')}</Text>
          <Text>{ticket.status === 'received' ? t('waitingForReview') : t('assignedToYou')}</Text>
          {!!ticket.user_remark && <Text>User’s remarks: {ticket.user_remark}</Text>}

{ticket.status === 'in_progress' && (
  <View>
    <Text style={{ fontWeight: '600', marginBottom: 6 }}>
      {t('resolutionRemark')}
    </Text>
    <TextInput
      value={resolutionById[ticket.id] ?? ''}
      onChangeText={(text) =>
        setResolutionById((current) => ({ ...current, [ticket.id]: text }))
      }
      placeholder={t('resolutionHint')}
      multiline
      maxLength={1000}
      editable={busyId !== ticket.id}
      textAlignVertical="top"
      style={{
        minHeight: 88,
        borderWidth: 1,
        borderColor: '#AAB4BE',
        borderRadius: 8,
        padding: 10,
      }}
    />
  </View>
)}
          <Button
            title={ticket.status === 'received' ? t('takeRequest') : t('markCompleted')}
            disabled={busyId !== null}
            onPress={() => updateTicket(
              ticket.id,
              ticket.status === 'received' ? 'take' : 'complete'
            )}
          />
        </View>
      ))}
    </View>
  );
}