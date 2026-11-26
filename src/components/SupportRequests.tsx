import { useEffect, useState, useRef } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import auth from '@react-native-firebase/auth';
import { randomUUID } from 'expo-crypto';
import { useAppText, useSupportLabel } from './AppLanguage';


const STATUS_BADGES = {
  received: {
    label: 'Opened',
    backgroundColor: '#DBEAFE',
    color: '#1E40AF',
  },
  in_progress: {
    label: 'In progress',
    backgroundColor: '#FEF3C7',
    color: '#78350F',
  },
  resolved: {
    label: 'Resolved',
    backgroundColor: '#DCFCE7',
    color: '#166534',
  },
} as const;

type SupportRequest = {
  id: string;
  module: string;
  issue_code: string;
  status: keyof typeof STATUS_BADGES;
  user_remark: string | null;
  resolution_remark: string | null;
  engineer_remark?: string | null;
};

type Props = {
  apiBaseUrl: string;
  onBack: () => void;
};

function displayLabel(value: string) {
  const words = value.replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const SUPPORT_OPTIONS = {
  qr_scan: {
    label: 'Scan QR',
    issues: {
      camera_not_opening: 'Camera does not open',
      qr_not_recognized: 'QR code is not recognized',
    },
  },
  product_catalog: {
    label: 'Product catalog',
    issues: {
      catalog_not_loading: 'Catalog does not load',
      product_missing: 'A product is missing',
    },
  },
  product_pdf: {
    label: 'Product PDF',
    issues: {
      pdf_not_opening: 'PDF does not open',
      download_failed: 'Download failed',
    },
  },
  coupon_redemption: {
    label: 'Coupon redemption',
    issues: {
      coupon_rejected: 'Coupon was rejected',
      redemption_pending: 'Redemption is pending',
    },
  },
  other: {
  label: 'Other issue',
  issues: { other_issue: 'Other issue' },
},
} as const;

type SupportModule = keyof typeof SUPPORT_OPTIONS;

export default function SupportRequests({ apiBaseUrl, onBack }: Props) {
  const [requests, setRequests] = useState<SupportRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [selectedModule, setSelectedModule] = useState<SupportModule | null>(null);
  const [selectedIssue, setSelectedIssue] = useState('');
  const [userRemark, setUserRemark] = useState('');
  const pendingRequestId = useRef<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formMessage, setFormMessage] = useState('');
  const [refreshCount, setRefreshCount] = useState(0);
  const t = useAppText();
  const supportLabel = useSupportLabel();

  useEffect(() => {
    let active = true;

    async function loadRequests() {
      try {
        const user = auth().currentUser;
        if (!user) throw new Error('Please sign in again.');

        const token = await user.getIdToken();
        const response = await fetch(`${apiBaseUrl}/api/support-requests`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (!response.ok) {
          throw new Error(
            response.status === 401
              ? 'Please sign in again.'
              : 'Could not load your support requests.'
          );
        }

        const data = await response.json();
        if (active) setRequests(data.requests);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Please try again.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadRequests();
    setError('');
    return () => { active = false; };
  }, [apiBaseUrl, refreshCount]);

  async function submitRequest() {
  if (!selectedModule || !selectedIssue || submitting) return;
    if (selectedModule === 'other' && !userRemark.trim()) {
  setFormMessage('Please describe your issue before submitting.');
  return;
}
  setSubmitting(true);
  setFormMessage('');

  try {
    const user = auth().currentUser;
    if (!user) throw new Error('Please sign in again.');

    const token = await user.getIdToken();
    const requestId = pendingRequestId.current ?? randomUUID();
pendingRequestId.current = requestId;
    const response = await fetch(`${apiBaseUrl}/api/support-requests`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        module: selectedModule,
        issue_code: selectedIssue,
        user_remark: userRemark.trim(),
        client_request_id: requestId,

      }),
    });

    if (!response.ok) {
      throw new Error(
        response.status === 401
          ? 'Please sign in again.'
          : 'Could not submit your request.'
      );
    }

    const result = await response.json();
    pendingRequestId.current = null;
    setFormMessage(`Request #${result.id} received.`);
    setUserRemark('');
    setShowForm(false);
    setSelectedModule(null);
    setSelectedIssue('');
    setRefreshCount((count) => count + 1);
  } catch (err) {
    setFormMessage(err instanceof Error ? err.message : 'Please try again.');
  } finally {
    setSubmitting(false);
  }
}

  return (
    <View style={{ padding: 20, backgroundColor: 'white', borderRadius: 16 }}>
      <Pressable onPress={onBack} accessibilityRole="button">
        <Text>‹ {t('backHome')}</Text>
      </Pressable>

/*ticket card*/
      <Text style={{ fontSize: 28, fontWeight: '700', color: '#102A43', marginVertical: 16 }}>
        {t('myRequests')}
      </Text>

        {!showForm ? (
  <Pressable
    accessibilityRole="button"
    onPress={() => {
      setFormMessage('');
      setShowForm(true);
    }}
    style={({ pressed }) => ({
  minHeight: 48,
  alignItems: 'center',
  justifyContent: 'center',
  backgroundColor: pressed ? '#163E64' : '#0B2E52',
  borderRadius: 10,
  marginBottom: 18,
})}
  >
    <Text style={{ color: '#FFFFFF', fontSize: 16, fontWeight: '700' }}>
      {t('raiseRequest')}
    </Text>
  </Pressable>
) : (
  <View style={{ gap: 10, marginBottom: 16 }}>
    <Text style={{ fontWeight: '600' }}>{t('whichModule')}</Text>

    {(Object.keys(SUPPORT_OPTIONS) as SupportModule[]).map((key) => (
      <Pressable
        key={key}
        disabled={submitting}
        onPress={() => {
          setSelectedModule(key);
          setSelectedIssue(key === 'other' ? 'other_issue' : '');
          setFormMessage('');
        }}
        style={{ paddingVertical: 6 }}
      >
        <Text>
          {selectedModule === key ? '●' : '○'} {supportLabel(key)}
        </Text>
      </Pressable>
    ))}

    {selectedModule && (
      <>
        <Text style={{ fontWeight: '600' }}>{t('whatHappened')}</Text>

        {Object.entries(SUPPORT_OPTIONS[selectedModule].issues).map(
          ([code, label]) => (
            <Pressable
              key={code}
              disabled={submitting}
              onPress={() => setSelectedIssue(code)}
              style={{ paddingVertical: 6 }}
            >
              <Text>{selectedIssue === code ? '●' : '○'} {supportLabel(code)}</Text>
            </Pressable>
          )
        )}
      </>
    )}

{selectedModule && (
  <View>
    <Text style={{ fontWeight: '600', marginBottom: 6 }}>
      {selectedModule === 'other'
        ? 	t('describeIssue')
        : t('additionalRemarks')}
    </Text>

    <TextInput
      value={userRemark}
      onChangeText={setUserRemark}
      placeholder={t('supportHint')}
      multiline
      maxLength={1000}
      editable={!submitting}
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

    <Pressable
      accessibilityRole="button"
      disabled={!selectedIssue || submitting}
      onPress={submitRequest}
      style={{
        padding: 12,
        borderRadius: 8,
        backgroundColor: selectedIssue && !submitting ? '#0B2545' : '#687888',
      }}
    >
      <Text style={{ color: 'white', textAlign: 'center' }}>
        {submitting ? t('submitting') : t('submitRequest')}
      </Text>
    </Pressable>

    <Pressable
      disabled={submitting}
     onPress={() => {
  pendingRequestId.current = null;
  setUserRemark('');
  setShowForm(false);
  setSelectedModule(null);
  setSelectedIssue('');
  setFormMessage('');
      }}
    >
      <Text>{t('cancel')}</Text>
    </Pressable>
  </View>
)}

{!!formMessage && (
  <Text accessibilityLiveRegion="polite" style={{ marginVertical: 8 }}>
    {formMessage}
  </Text>
)}

      {loading && <ActivityIndicator />}
      {!!error && <Text>{error}</Text>}

      {!loading && !error && requests.length === 0 && (
        <Text>{t('noRequests')}</Text>
      )}

     {requests.map((request) => {
  const badge = STATUS_BADGES[request.status];

  return (
    <View
      key={request.id}
      style={{
        padding: 16,
        marginBottom: 12,
        backgroundColor: '#FFFFFF',
        borderWidth: 1,
        borderColor: '#CFD8E3',
        borderRadius: 14,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 17, fontWeight: '700', color: '#102A43' }}>
            {supportLabel(request.issue_code)}
          </Text>
          <Text style={{ marginTop: 4, fontSize: 14, color: '#526579' }}>
            Request #{request.id}
          </Text>
        </View>

        <View
          style={{
            backgroundColor: badge.backgroundColor,
            borderRadius: 12,
            paddingHorizontal: 10,
            paddingVertical: 5,
          }}
        >
          <Text style={{ color: badge.color, fontWeight: '700' }}>
            {t(request.status)}
          </Text>
        </View>
      </View>

      {!!request.user_remark && (
        <Text style={{ marginTop: 12, color: '#334E68' }}>
          <Text style={{ fontWeight: '600' }}>Your remark: </Text>
          {request.user_remark}
        </Text>
      )}

      {!!request.engineer_remark && (
        <Text style={{ marginTop: 8, color: '#334E68' }}>
          <Text style={{ fontWeight: '600' }}>Engineer’s reply: </Text>
          {request.engineer_remark}
        </Text>
      )}
    </View>
  );
})}
    </View>
  );
}