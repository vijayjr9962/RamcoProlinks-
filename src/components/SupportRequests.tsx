import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import auth from '@react-native-firebase/auth';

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
  const [submitting, setSubmitting] = useState(false);
  const [formMessage, setFormMessage] = useState('');
  const [refreshCount, setRefreshCount] = useState(0);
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
        <Text>‹ Back to home</Text>
      </Pressable>

      <Text style={{ fontSize: 24, fontWeight: '600', marginVertical: 16 }}>
        My Support Requests
      </Text>

        {!showForm ? (
  <Pressable
    accessibilityRole="button"
    onPress={() => {
      setFormMessage('');
      setShowForm(true);
    }}
    style={{ paddingVertical: 12 }}
  >
    <Text style={{ color: '#005A9C', fontWeight: '700' }}>
      + Raise a request
    </Text>
  </Pressable>
) : (
  <View style={{ gap: 10, marginBottom: 16 }}>
    <Text style={{ fontWeight: '600' }}>1. Which module needs help?</Text>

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
          {selectedModule === key ? '●' : '○'} {SUPPORT_OPTIONS[key].label}
        </Text>
      </Pressable>
    ))}

    {selectedModule && (
      <>
        <Text style={{ fontWeight: '600' }}>2. What happened?</Text>

        {Object.entries(SUPPORT_OPTIONS[selectedModule].issues).map(
          ([code, label]) => (
            <Pressable
              key={code}
              disabled={submitting}
              onPress={() => setSelectedIssue(code)}
              style={{ paddingVertical: 6 }}
            >
              <Text>{selectedIssue === code ? '●' : '○'} {label}</Text>
            </Pressable>
          )
        )}
      </>
    )}

{selectedModule && (
  <View>
    <Text style={{ fontWeight: '600', marginBottom: 6 }}>
      {selectedModule === 'other'
        ? 'Describe your issue (required)'
        : 'Additional remarks (optional)'}
    </Text>

    <TextInput
      value={userRemark}
      onChangeText={setUserRemark}
      placeholder="Tell the support team what happened"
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
        {submitting ? 'Submitting…' : 'Submit request'}
      </Text>
    </Pressable>

    <Pressable
      disabled={submitting}
      onPress={() => {
        setUserRemark('');
        setShowForm(false);
        setSelectedModule(null);
        setSelectedIssue('');
        setFormMessage('');
      }}
    >
      <Text>Cancel</Text>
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
        <Text>You have no support requests yet.</Text>
      )}

     {requests.map((request) => (
  <View key={request.id} style={{ paddingVertical: 12 }}>
    <Text>{displayLabel(request.module)}</Text>

<View
  style={{
    alignSelf: 'flex-start',
    marginTop: 6,
    marginBottom: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: STATUS_BADGES[request.status].backgroundColor,
  }}
>
  <Text
    style={{
      color: STATUS_BADGES[request.status].color,
      fontWeight: '700',
    }}
  >
    {STATUS_BADGES[request.status].label}
  </Text>
</View>

    {request.user_remark ? (
      <Text>Your remark: {request.user_remark}</Text>
    ) : null}

    {request.engineer_remark ? (
      <Text>Engineer’s remark: {request.engineer_remark}</Text>
    ) : null}
  </View>
))}
    </View>
  );
}