import type { FirebaseAuthTypes } from '@react-native-firebase/auth';
import auth from '@react-native-firebase/auth';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import { CameraView, useCameraPermissions } from 'expo-camera';
import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import * as Sharing from 'expo-sharing';
import * as Speech from 'expo-speech';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { AppLanguageButton, useAppLanguage, useAppText } from '../components/AppLanguage';
import SupportInbox from '../components/SupportInbox';
import SupportRequests from '../components/SupportRequests';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

type Step =
  | 'login'
  | 'form'
  | 'otp'
  | 'registered-login'
  | 'registered-otp'
  | 'home'
  | 'scan'
  | 'catalog'
  | 'pdf'
  | 'chat'
  | 'support'
  | 'support-inbox';

const categories = [
  'Retailer',
  'Distributor',
  'Dealer',
  'Service Partner',
  'Other',
];
const products = [
  {
    id: '1',
    name: 'ramcoProductone',
    category: 'cement',
    description: 'ramcoSupercrete',
    image: require('../../assets/images/products/ramco-product-1.webp'),
    youtubeUrl: 'https://youtu.be/VndIDutNkGM?si=FUASS4Fnx96Dt1ZN',
  },
  {
    id: '2',
    name: 'ramcoProducttwo',
    category: 'cement',
    description: 'ramcoSupergrade',
    image: require('../../assets/images/products/ramco-product-2.webp'),
    youtubeUrl: 'https://youtu.be/hZMeaVp7meo?si=CYl-TjEyF06UIKT5',
  },
  {
    id: '3',
    name: 'ramcoProductthree',
    category: 'construction',
    description: 'ramcoSuperfineEfc',
    image: require('../../assets/images/products/ramco-product-3.webp'),
    youtubeUrl: 'https://youtu.be/G87ImqxUIoA?si=98CAO3wqb_fqsWPK',
  },
] as const;
const API_BASE_URL = 'https://ramcoprolinks-production.up.railway.app';

// Development OTP only. This does not send an SMS.
const TEST_OTP = '123456';

type PdfDocument = {
  id: number;
  title: string;
  file_name: string;
};

type NotificationItem = {
  id: number | string;
  title: string;
  message: string;
  created_by: string;
  image_url: string | null;
};

type ChatLanguage = 'English' | 'Tamil' | 'Hindi';  

type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

const LANGUAGE_PROMPT: ChatMessage = {
  role: 'assistant',
  content:
    'Welcome to Ramco Prolinks! Which language would you like to use?\n' +
    'Type English, தமிழ் (Tamil), or हिंदी (Hindi).',
};

const LANGUAGE_GREETING: Record<ChatLanguage, string> = {
  English: 'Welcome to Ramco Prolinks! How can I help you?',
  Tamil: 'ராம்கோ ப்ரோலிங்க்ஸுக்கு வரவேற்கிறோம்! உங்களுக்கு எப்படி உதவலாம்?',
  Hindi: 'रामको प्रोलिंक्स में आपका स्वागत है! मैं आपकी क्या मदद कर सकता हूँ?',
};

function readChatLanguage(input: string): ChatLanguage | null {
  const text = input.trim().toLowerCase();
  if (/\b(english|en)\b|ஆங்கிலம்|अंग्रेज़ी/u.test(text)) return 'English';
  if (/\b(tamil|tamizh|ta)\b|தமிழ்|तमिल/u.test(text)) return 'Tamil';
  if (/\b(hindi|hi)\b|हिन्दी|हिंदी|இந்தி/u.test(text) && text !== 'hi') return 'Hindi';
  return null;
}

const WELCOME_MESSAGE: ChatMessage = {
  role: 'assistant',
  content: 'Welcome to Ramco Prolinks! Type English, தமிழ், or हिन्दी to choose your chat language.',
};

type VoiceInput = {
  transcript: string;
  language: ChatLanguage | 'Unknown';
};

function VoiceMessageButton({
  disabled,
  onVoiceInput,
}: {
  disabled: boolean;
  onVoiceInput: (input: VoiceInput) => Promise<void>;
}) {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [clipReady, setClipReady] = useState(false);
  const t = useAppText();

  async function toggleRecording() {
    if (busy) return;
    setBusy(true);

    try {
      if (recording) {
  await recorder.stop();
  setRecording(false);
  const uri = recorder.uri;
  await setAudioModeAsync({ allowsRecording: false });

  if (!uri) throw new Error('No recording was saved. Please try again.');

  const user = auth().currentUser;
  if (!user) throw new Error('Please sign in again.');

  const idToken = await user.getIdToken();
  const upload = await FileSystem.uploadAsync(
    `${API_BASE_URL}/api/chat/transcribe`,
    uri,
    {
      httpMethod: 'POST',
      uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'audio/mp4',
      },
    }
  );

  if (upload.status === 413) {
    throw new Error('The recording is too long. Please use a shorter message.');
  }
  if (upload.status === 404) {
    throw new Error('The voice transcription route is unavailable on the server.');
  }

  const result = JSON.parse(upload.body);
  if (upload.status !== 200 || !result.transcript?.trim()) {
    throw new Error(result.message || 'Please record your message again.');
  }

  if (auth().currentUser?.uid !== user.uid) return;
  setClipReady(true);
  await onVoiceInput({
    transcript: result.transcript.trim(),
    language: result.language,
  });


  return;
}

      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(t('microphoneNeeded'), t('microphoneHint'));
        return;
      }

      await setAudioModeAsync({ allowsRecording: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setClipReady(false);
      setRecording(true);
    } catch (error) {
      Alert.alert(t('microphoneUnavailable'), t('retry'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View>
      <Pressable
  accessibilityRole="button"
  disabled={busy || (disabled && !recording)}
  onPress={toggleRecording}
  style={[
    styles.primaryButton,
    {
      alignSelf: 'flex-start',
      marginTop: 8,
      marginBottom: 8,
      opacity: busy || (disabled && !recording) ? 0.5 : 1,
    },
    recording && { backgroundColor: '#A32626' },
  ]}
>
  <Text style={styles.primaryButtonText}>
    {recording ? t('stopRecording') : t('recordVoice')}
  </Text>
</Pressable>
      {clipReady && <Text>{t('voiceRecorded')}</Text>}
    </View>
  );
}

const SCREEN_TEXT = {
  English: {
    otherUser: 'Other Ramco User',
    assistant: 'AI Assistant',
    assistantHint: 'Ask a question about Ramco Prolinks.',
  },
  Tamil: {
    otherUser: 'பிற ராம்கோ பயனர்',
    assistant: 'AI உதவியாளர்',
    assistantHint: 'ராம்கோ ப்ரோலிங்க்ஸ் பற்றி கேள்வி கேளுங்கள்.',
  },
  Hindi: {
    otherUser: 'अन्य रामको उपयोगकर्ता',
    assistant: 'एआई सहायक',
    assistantHint: 'रामको प्रोलिंक्स के बारे में सवाल पूछें।',
  },
};

const UI_TEXT = {
  ok: ['OK', 'சரி', 'ठीक है'],
  supportUpdates: ['Support updates', 'ஆதரவு புதுப்பிப்புகள்', 'सहायता अपडेट'],
  openInbox: ['Open inbox', 'இன்பாக்ஸைத் திறக்கவும்', 'इनबॉक्स खोलें'],
  viewMyRequests: ['View my requests', 'எனது கோரிக்கைகளைப் பார்க்கவும்', 'मेरे अनुरोध देखें'],
  brandName: ['RAMCO PROLINKS', 'ராம்கோ ப்ரோலிங்க்ஸ்', 'रामको प्रोलिंक्स'],
  signIn: ['Sign in to continue', 'தொடர உள்நுழையவும்', 'जारी रखने के लिए लॉग इन करें'],
  signIntoContinue: ['Sign in to continue','தொடர உள்நுழையவும்','जारी रखने के लिए लॉग इन करें'],
  yourDetails: ['Your details', 'உங்கள் விவரங்கள்', 'आपका विवरण'],
  existingLogin: ['Existing user login', 'ஏற்கெனவே உள்ள பயனர் உள்நுழைவு', 'मौजूदा उपयोगकर्ता का लॉगिन'],
  name: ['Name', 'பெயர்', 'नाम'],
  phone: ['Phone number', 'தொலைபேசி எண்', 'फ़ोन नंबर'],
  category: ['Category', 'வகை', 'श्रेणी'],
  pincode: ['Pincode', 'அஞ்சல் குறியீடு', 'पिन कोड'],
  enterName: ['Enter your name', 'உங்கள் பெயரை உள்ளிடவும்', 'अपना नाम दर्ज करें'],
  phoneHint: ['10-digit phone number', '10 இலக்கத் தொலைபேசி எண்', '10 अंकों का फ़ोन नंबर'],
  pincodeHint: ['6-digit pincode', '6 இலக்க அஞ்சல் குறியீடு', '6 अंकों का पिन कोड'],
  enterOtp: ['Enter your OTP', 'உங்கள் OTP-ஐ உள்ளிடவும்', 'अपना OTP दर्ज करें'],
  verifyOtp: ['Verify OTP', 'OTP-ஐ சரிபார்க்கவும்', 'OTP सत्यापित करें'],
  alreadyRegistered: ['Already registered? Log in', 'ஏற்கனவே பதிவு செய்துள்ளீர்களா? உள்நுழையவும்', 'पहले से पंजीकृत हैं? लॉग इन करें'],
  backToDetails: ['Back to details', 'விவரங்களுக்குத் திரும்பவும்', 'विवरण पर वापस जाएँ'],
  phoneVerification: ['PHONE VERIFICATION', 'தொலைபேசி எண் சரிபார்ப்பு', 'फ़ोन नंबर सत्यापन'],
  otpLabel: ['OTP', 'OTP', 'OTP'],
  submit: ['Submit', 'சமர்ப்பிக்கவும்', 'जमा करें'],
  continue: ['Continue', 'தொடரவும்', 'जारी रखें'],
  home: ['Home', 'முகப்பு', 'होम'],
  backHome: ['‹ Back to home', '‹ முகப்புக்குத் திரும்பு', '‹ होम पर वापस जाएँ'],
  scanQr: ['Scan QR', 'QR குறியீட்டை ஸ்கேன் செய்யவும்', 'QR कोड स्कैन करें'],
  catalog: ['Product Catalog', 'தயாரிப்புப் பட்டியல்', 'उत्पाद सूची'],
  openPdf: ['Open Product PDF', 'தயாரிப்பு PDF-ஐ திறக்கவும்', 'उत्पाद की PDF खोलें'],
  downloadPdf: ['Download PDF', 'PDF-ஐ பதிவிறக்கவும்', 'PDF डाउनलोड करें'],
  coupon: ['Coupon Redemption', 'கூப்பனைப் பயன்படுத்தவும்', 'कूपन भुनाएँ'],
  myRequests: ['My Support Requests', 'எனது உதவிக் கோரிக்கைகள்', 'मेरे सहायता अनुरोध'],
  supportInbox: ['Support Inbox', 'உதவிக் கோரிக்கைகளின் பட்டியல்', 'सहायता अनुरोधों की सूची'],
  logOut: ['Log out', 'வெளியேறு', 'लॉग आउट करें'],
  chatPlaceholder: ['Type your question', 'உங்கள் கேள்வியைத் தட்டச்சு செய்யவும்', 'अपना सवाल लिखें'],
  chatWaiting: ['Assistant is replying…', 'உதவியாளர் பதிலளிக்கிறார்…', 'सहायक जवाब दे रहा है…'],
  send: ['Send', 'அனுப்பு', 'भेजें'],
  ticketDraft: ['Support ticket draft', 'உதவிக் கோரிக்கை வரைவு', 'सहायता अनुरोध का मसौदा'],
  submitTicket: ['Submit ticket', 'கோரிக்கையைச் சமர்ப்பிக்கவும்', 'अनुरोध जमा करें'],
  cancelDraft: ['Cancel draft', 'வரைவை ரத்து செய்யவும்', 'मसौदा रद्द करें'],
  connectWithRamcoprolinks: ['Connect with Ramco Prolinks','ராம்கோ ப்ரோலிங்க்ஸுடன் இணையுங்கள்','रामको प्रोलिंक्स से जुड़ें'],
  enterYourregisteredPhonenumber: ['Enter your registered phone number','நீங்கள் பதிவு செய்த தொலைபேசி எண்ணை உள்ளிடவும்','अपना पंजीकृत फ़ोन नंबर दर्ज करें'],
otpInstructions: ['Enter the verification code to continue.','தொடர சரிபார்ப்புக் குறியீட்டை உள்ளிடவும்.','जारी रखने के लिए सत्यापन कोड दर्ज करें।'],
testOtpFor: ['Test OTP for', 'சோதனை OTP', 'परीक्षण OTP'],
backToHome: ['Back to home', 'முகப்புக்குத் திரும்பவும்', 'होम पर वापस जाएँ'],
ramcoProductCatalog: ['Ramco Product Catalog', 'ராம்கோ தயாரிப்புப் பட்டியல்', 'रामको उत्पाद सूची'],
openProductPdf: ['Open Product PDF', 'தயாரிப்பு PDF-ஐ திறக்கவும்', 'उत्पाद की PDF खोलें'],
couponRedemption: ['Coupon Redemption', 'கூப்பன் மீட்பு', 'कूपन रिडेम्प्शन'],
couponRedemptionMessage: ['Coupon redemption will be added next.','கூப்பன் மீட்பு வசதி அடுத்து சேர்க்கப்படும்.','कूपन रिडेम्प्शन की सुविधा आगे जोड़ी जाएगी।'],
aiAssistant: ['AI Assistant', 'AI உதவியாளர்', 'AI सहायक'],
mySupportRequests: ['My Support Requests', 'எனது ஆதரவுக் கோரிக்கைகள்', 'मेरे सहायता अनुरोध'],
ramcoProductone: ['Ramco Product 1', 'ராம்கோ தயாரிப்பு 1', 'रामको उत्पाद 1'],
ramcoProducttwo: ['Ramco Product 2', 'ராம்கோ தயாரிப்பு 2', 'रामको उत्पाद 2'],
ramcoProductthree: ['Ramco Product 3', 'ராம்கோ தயாரிப்பு 3', 'रामको उत्पाद 3'],
cement: ['Cement', 'சிமெண்டு', 'सीम ेंट'],
construction: ['Construction', 'கட்டுமானம்', 'निर्माण'],
ramcoSupercrete: ['Ramco Supercrete', 'ராம்கோ சூப்பர்கிரீட்', 'रामको सुपरक्रीट'],
ramcoSupergrade: ['Ramco Supergrade', 'ராம்கோ சூப்பர்கிரேடு', 'रामको सुपरग्रेड'],
ramcoSuperfineEfc: ['Ramco Superfine EFC', 'ராம்கோ சூப்பர்ஃபைன் EFC', 'रामको सुपरफाइन EFC'],
tapToWatchVideo: [
  'Tap to watch video',
  'வீடியோவைப் பார்க்கத் தட்டவும்',
  'वीडियो देखने के लिए टैप करें',
],
} as const;

const LANGUAGE_COLUMN = { English: 0, Tamil: 1, Hindi: 2 } as const;

export default function HomeScreen() {
  const [step, setStep] = useState<Step>('login');
  const [pdfDocuments, setPdfDocuments] = useState<PdfDocument[]>([]);
  const [selectedPdfId, setSelectedPdfId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [pincode, setPincode] = useState('');
  const [category, setCategory] = useState('');
  const [showCategories, setShowCategories] = useState(false);

  const [loginPhone, setLoginPhone] = useState('');
  const [otp, setOtp] = useState('');

  const [cameraPermission, requestCameraPermission] =
    useCameraPermissions();
  const [scannedData, setScannedData] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [popupNotification, setPopupNotification] =
  useState<NotificationItem | null>(null);
  const [activePhone, setActivePhone] = useState('');
  const [chatInput, setChatInput] = useState('');
  const [ticketDraft, setTicketDraft] = useState<string | null>(null);
  const ticketRequestId = useRef<string | null>(null);
  const submittingTicket = useRef(false);
  const [chatLoading, setChatLoading] = useState(false);
  const { language: chatLanguage } = useAppLanguage();
  const labels = SCREEN_TEXT[chatLanguage];
  const ui = (key: keyof typeof UI_TEXT) =>
    UI_TEXT[key][LANGUAGE_COLUMN[chatLanguage]];
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    { role: 'assistant', content: LANGUAGE_GREETING[chatLanguage] },]);
  const [registrationConfirmation, setRegistrationConfirmation] =
  useState<FirebaseAuthTypes.ConfirmationResult | null>(null);
  const [loginConfirmation, setLoginConfirmation] =
  useState<FirebaseAuthTypes.ConfirmationResult | null>(null);
  const [engineerUid, setEngineerUid] = useState<string | null>(null);
  const t = useAppText();

useEffect(() => {
  let active = true;
  const user = auth().currentUser;
  setEngineerUid(null);

  if (step === 'home' && user) {
    const checkEngineerAccess = async () => {
      try {
        const token = await user.getIdToken();
        const response = await fetch(
          `${API_BASE_URL}/api/support/engineer-access`,
          { headers: { Authorization: `Bearer ${token}` } }
        );

        if (active && response.ok && auth().currentUser?.uid === user.uid) {
          setEngineerUid(user.uid);
        }
      } catch {
        // Keep the inbox button hidden if the access check fails.
      }
    };

    void checkEngineerAccess();
  }

  return () => {
    active = false;
  };
}, [step, activePhone]);

  useEffect(() => {
  if (step === 'chat') {
    setChatMessages([{ role: 'assistant', content: LANGUAGE_GREETING[chatLanguage] }]);
    setChatInput('');
  }
}, [step, activePhone, chatLanguage]);

  useEffect(() => {
  let isActive = true;

  const loadNotifications = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/notifications`);
      if (!response.ok) return;

      const rows: NotificationItem[] = await response.json();
      if (isActive) setNotifications(rows);
    } catch (error) {
      console.log('Could not fetch notifications:', error);
    }
  };

  loadNotifications();
  const timer = setInterval(loadNotifications, 10000);

  

  return () => {
    isActive = false;
    clearInterval(timer);
  };
}, []);

  async function submitForm() {
    if (
      !name.trim() ||
      phone.length !== 10 ||
      !category ||
      pincode.length !== 6
    ) {
      Alert.alert(
        'Check your details',
        'Enter your name, 10-digit phone number, category, and 6-digit pincode.'
      );
      return;
    }

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/registrations/check-phone`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone }),
        }
      );

      const result = await response.json();

      if (!response.ok) {
        Alert.alert(
          'Phone check failed',
          result.message || 'Could not check this number.'
        );
        return;
      }

      if (result.exists) {
        Alert.alert(
          'Phone number already exists',
          'Use the “Already registered? Log in” option instead.'
        );
        return;
      }

      const confirmation = await auth().signInWithPhoneNumber(`+91${phone}`);
setRegistrationConfirmation(confirmation);
setOtp('');
setStep('otp');
    } catch (error) {
      Alert.alert(
        'Phone check failed',
        error instanceof Error
          ? error.message
          : 'Could not connect to the server.'
      );
    }
  }
  async function downloadSelectedPdf() {
  try {
    if (selectedPdfId === null) {
      throw new Error('Open a PDF from the list first.');
    }

    const file = await File.downloadFileAsync(
      `${API_BASE_URL}/api/documents/${selectedPdfId}/pdf`,
      new File(Paths.document, `ramco-document-${selectedPdfId}.pdf`),
      { idempotent: true }
    );

    Alert.alert('Download complete', 'The PDF was saved by the app.');

    await Sharing.shareAsync(file.uri, {
      mimeType: 'application/pdf',
      dialogTitle: 'Save or share PDF',
    });
  } catch (error) {
    Alert.alert(
      'Download failed',
      error instanceof Error ? error.message : 'Could not download the PDF.'
    );
  }
}
  async function verifyRegistrationOtp() {
  if (!registrationConfirmation) {
    Alert.alert('Code not sent', 'Go back and request a new code.');
    return;
  }

  try {
    // Firebase checks the code the user entered.
    await registrationConfirmation.confirm(otp);

    const firebaseUser = auth().currentUser;

if (!firebaseUser) {
  throw new Error('Firebase sign-in did not complete. Please try again.');
}

const idToken = await firebaseUser.getIdToken();

    const response = await fetch(`${API_BASE_URL}/api/registrations`, {
      method: 'POST',
      headers: {
      'Content-Type': 'application/json',
       Authorization: `Bearer ${idToken}`,
        },
      body: JSON.stringify({
        name: name.trim(),
        phone,
        category,
        pincode,
      }),
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.message || 'Could not save your registration.');
    }

    await registerDevicePushToken(phone);

    Alert.alert(
      'Registration successful',
      'Your details have been saved.',
      [{ text: 'Continue', onPress: () => openHomeWithNotifications(phone) }]
    );
  } catch (error) {
    Alert.alert(
      'Registration failed',
      error instanceof Error
        ? error.message
        : 'Could not verify the code or save your registration.'
    );
  }
}



  async function submitExistingLogin() {
    if (!/^\d{10}$/.test(loginPhone)) {
      Alert.alert(t('checkPhone'), t('invalidPhone'));
      return;
    }

    try {
      const response = await fetch(
        `${API_BASE_URL}/api/registrations/check-phone`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone: loginPhone }),
        }
      );

      const result = await response.json();

      if (!response.ok) {
        Alert.alert(
          'Phone check failed',
          result.message || 'Could not check this number.'
        );
        return;
      }

      if (!result.exists) {
        Alert.alert(
          'Number not registered',
          'Register as a new user first.'
        );
        return;
      }

      const confirmation = await auth().signInWithPhoneNumber(`+91${loginPhone}`);
setLoginConfirmation(confirmation);
setOtp('');
setStep('registered-otp');
    } catch (error) {
      Alert.alert(
        'Login failed',
        error instanceof Error
          ? error.message
          : 'Could not connect to the server.'
      );
    }
  }

 async function verifyExistingLoginOtp() {
  if (!loginConfirmation) {
    Alert.alert('Code not sent', 'Go back and request a new code.');
    return;
  }

  try {
    await loginConfirmation.confirm(otp);
    await registerDevicePushToken(loginPhone);

    Alert.alert('Login successful', 'Welcome back.', [
      {
        text: 'continue',
        onPress: () => openHomeWithNotifications(loginPhone),
      },
    ]);
  } catch (error) {
    Alert.alert(
      'Login failed',
      error instanceof Error
        ? error.message
        : 'Could not verify the code. Please try again.'
    );
  }
}



  async function logOut() {
  try {
    const user = auth().currentUser;

if (user && Platform.OS !== 'web') {
  const expoPushToken = await SecureStore.getItemAsync('registeredExpoPushToken');

  if (expoPushToken) {
    const idToken = await user.getIdToken();

    const response = await fetch(`${API_BASE_URL}/api/device-push-tokens`, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ expoPushToken }),
    });

    if (!response.ok) {
      throw new Error('Could not unlink notifications on this device.');
    }

    await SecureStore.deleteItemAsync('registeredExpoPushToken');
  }
}

await auth().signOut();
  } catch {
    Alert.alert('Logout failed', 'Please try again.');
    return;
  }

  setName('');
  setPhone('');
  setPincode('');
  setCategory('');
  setLoginPhone('');
  setOtp('');
  setShowCategories(false);
  setScannedData(null);
  setActivePhone('');
  resetChat();
  setRegistrationConfirmation(null);
  setLoginConfirmation(null);
  setStep('login');
  setTicketDraft(null);
};

  function handleQrScanned(data: string) {
    if (scannedData) return;

    setScannedData(data);
    Alert.alert('QR scanned', data);
  }
async function openProductVideo(url: string) {
  if (!url.startsWith('https://www.youtube.com/') &&
      !url.startsWith('https://youtu.be/')) {
    Alert.alert('Video link needed', 'Add this product’s YouTube link in the products list.');
    return;
  }

  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert('Could not open video', 'Check the YouTube link and try again.');
  }
}

async function openDatabasePdf() {
  try {
    const response = await fetch(`${API_BASE_URL}/api/documents/${selectedPdfId}`);
    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.message || 'Could not fetch the PDF.');
    }

    // Remove a data-URL prefix if the database value includes one.
    const base64 = String(result.pdfBase64)
      .split(',')
      .pop()
      ?.replace(/\s/g, '');

    if (!base64) {
      throw new Error('The PDF data is empty.');
    }

    const pdfFile = new File(Paths.cache, 'ramco-catalog.pdf');

    await FileSystem.writeAsStringAsync(pdfFile.uri, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });

    await File.preview(pdfFile, { title: result.fileName || 'Ramco PDF' });
  } catch (error) {
    Alert.alert(
      'Could not open PDF',
      error instanceof Error ? error.message : 'Please try again.'
    );
  }
}

function resetChat() {
  setChatMessages([{ role: 'assistant', content: LANGUAGE_GREETING[chatLanguage] }]);
  setChatInput('');
}



async function showSupportLoginAlert(): Promise<'home' | 'opened'> {
  const user = auth().currentUser;
  if (!user) return 'home';

  try {
    const token = await user.getIdToken();
    const response = await fetch(`${API_BASE_URL}/api/support/login-alerts`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!response.ok) throw new Error(`Support alerts: HTTP ${response.status}`);

    const data: {
      waitingCount: number;
      closedTickets: { id: string }[];
    } = await response.json();

    if (auth().currentUser?.uid !== user.uid) return 'home';

    const ids = data.closedTickets.map((ticket) => ticket.id);
    const waiting = data.waitingCount;
    if (!ids.length && !waiting) return 'home';

    const lines: string[] = [];
    if (waiting > 0) {
      lines.push(`${waiting} support ${waiting === 1 ? 'request is' : 'requests are'} waiting for review.`);
    }
    if (ids.length === 1) {
      lines.push(`Your ticket #${ids[0]} has been closed.`);
    } else if (ids.length > 1) {
      lines.push(`Your tickets have been closed: ${ids.map((id) => `#${id}`).join(', ')}.`);
    }

    const choice = await new Promise<'ok' | 'inbox' | 'requests'>((resolve) => {
      Alert.alert(ui('supportUpdates'), lines.join('\n\n'), [
        ...(waiting > 0
          ? [{ text: ui('openInbox'), onPress: () => resolve('inbox') }]
          : []),
        ...(ids.length > 0
          ? [{ text: ui('viewMyRequests'), onPress: () => resolve('requests') }]
          : []),
        { text: ui('ok'), onPress: () => resolve('ok') },
      ], { cancelable: false });
    });

    if (auth().currentUser?.uid !== user.uid) return 'home';

    // Opening the engineer inbox leaves personal closures unread.
    if (choice === 'inbox') {
      setStep('support-inbox');
      return 'opened';
    }

    if (ids.length) {
      try {
        const ack = await fetch(`${API_BASE_URL}/api/support/login-alerts/seen`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${await user.getIdToken()}`,
          },
          body: JSON.stringify({ ticketIds: ids }),
        });
        if (!ack.ok) console.warn('Ticket acknowledgement failed:', ack.status);
      } catch {
        console.warn('Ticket acknowledgement could not be sent.');
      }
    }

    if (choice === 'requests' && auth().currentUser?.uid === user.uid) {
      setStep('support');
      return 'opened';
    }
  } catch (error) {
    console.warn('Could not load support login alerts:', error);
  }

  return 'home';
}

async function openHomeWithNotifications(phoneNumber: string) {
  setActivePhone(phoneNumber);
  resetChat();
  setStep('home');
  const supportAction = await showSupportLoginAlert();
if (supportAction === 'opened') return;

  try {
    const response = await fetch(`${API_BASE_URL}/api/notifications`);
    if (!response.ok) return;

    const rows: NotificationItem[] = await response.json();

    if (rows.length > 0) {
      setTimeout(() => {
        setPopupNotification(rows[0]);
      }, 500);
    }
  } catch (error) {
    console.log('Could not load notifications:', error);
  }
}

async function registerDevicePushToken(phoneNumber: string) {
  try {
    if (Platform.OS === 'web') return;

    let permission = await Notifications.getPermissionsAsync();

    if (!permission.granted) {
      permission = await Notifications.requestPermissionsAsync();
    }

    if (!permission.granted) {
      console.log('Notification permission was not granted.');
      return;
    }

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'Default',
        importance: Notifications.AndroidImportance.MAX,
      });
    }

    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ??
      Constants.easConfig?.projectId;

    if (!projectId) {
      console.log('Expo project ID was not found.');
      return;
    }

    const expoPushToken = (
      await Notifications.getExpoPushTokenAsync({ projectId })
    ).data;



    const user = auth().currentUser;
if (!user) return;

const idToken = await user.getIdToken();

await SecureStore.setItemAsync('registeredExpoPushToken', expoPushToken);

const response = await fetch(`${API_BASE_URL}/api/device-push-tokens`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${idToken}`,
  },
  body: JSON.stringify({ phone: phoneNumber, expoPushToken }),
});

if (!response.ok) {
  console.log('Push registration failed with HTTP status', response.status);
}

    if (!response.ok) {
      console.log('Backend could not save the push token.');
    }
  } catch (error) {
    console.log('Could not register push token:', error);
  }
}

async function submitTicketDraft(
  language: ChatLanguage,
  voiceLocale?: string
) {
  const description = ticketDraft?.trim();
  const requestId = ticketRequestId.current;
  if (!description || !requestId || submittingTicket.current || chatLoading) return;

  const messages = {
    English: {
      success: (id: number) => `Support ticket number ${id} was submitted.`,
      failure: 'I could not confirm submission. Please retry this draft.',
    },
    Tamil: {
      success: (id: number) => `ஆதரவு கோரிக்கை எண் ${id} சமர்ப்பிக்கப்பட்டது.`,
      failure: 'சமர்ப்பிப்பை உறுதிப்படுத்த முடியவில்லை. மீண்டும் முயற்சி செய்யுங்கள்.',
    },
    Hindi: {
      success: (id: number) => `सहायता टिकट नंबर ${id} जमा हो गया है।`,
      failure: 'टिकट जमा होने की पुष्टि नहीं हुई। कृपया फिर से कोशिश करें।',
    },
  }[language];

  const user = auth().currentUser;
  if (!user) {
    Alert.alert('Sign in required', 'Please sign in again.');
    return;
  }

  submittingTicket.current = true;
  setChatLoading(true);

  try {
    const token = await user.getIdToken();
    const response = await fetch(`${API_BASE_URL}/api/support-requests`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        module: 'other',
        issue_code: 'other_issue',
        user_remark: description,
        client_request_id: requestId,
      }),
    });

    if (!response.ok) throw new Error('Ticket request failed.');
    const result = await response.json();
    const id = Number(result.id);
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('Missing ticket number.');

    if (auth().currentUser?.uid !== user.uid) return;

    ticketRequestId.current = null;
    setTicketDraft(null);
    if (voiceLocale) {
      Speech.speak(messages.success(id), { language: voiceLocale });
    } else {
      Alert.alert(messages.success(id));
    }
  } catch {
    if (auth().currentUser?.uid !== user.uid) return;

    if (voiceLocale) {
      Speech.speak(messages.failure, { language: voiceLocale });
    } else {
      Alert.alert(messages.failure);
    }
  } finally {
    submittingTicket.current = false;
    setChatLoading(false);
  }
}

  async function sendChatMessage(voice?: VoiceInput) {
  const question = (voice?.transcript ?? chatInput).trim();
  if (!question || chatLoading) return;

  const speechLocale: Record<ChatLanguage, string> = {
    English: 'en-IN',
    Tamil: 'ta-IN',
    Hindi: 'hi-IN',
  };

  const detected = voice?.language;
  const spokenLanguage =
    detected === 'English' || detected === 'Tamil' || detected === 'Hindi'
      ? detected
      : null;

  const replyLanguage = spokenLanguage ?? chatLanguage;
  if (!replyLanguage) return;
  if (ticketDraft !== null) {
  const command = question
    .toLowerCase()
    .replace(/[.!?,।]+$/u, '')
    .trim();

  const confirmCommands = ['confirm ticket', 'submit ticket', 'சமர்ப்பி', 'टिकट जमा करो'];
  const cancelCommands = ['cancel ticket', 'ரத்து செய்', 'टिकट रद्द करो'];

  if (confirmCommands.includes(command)) {
    if (!voice) setChatInput('');
    await submitTicketDraft(
      replyLanguage,
      voice ? speechLocale[replyLanguage] : undefined
    );
    return;
  }

  if (cancelCommands.includes(command)) {
    ticketRequestId.current = null;
    setTicketDraft(null);

    if (voice) {
      const cancelled = {
        English: 'Ticket draft cancelled.',
        Tamil: 'கோரிக்கை வரைவு ரத்து செய்யப்பட்டது.',
        Hindi: 'टिकट का मसौदा रद्द कर दिया गया है।',
      };
      Speech.speak(cancelled[replyLanguage], { language: speechLocale[replyLanguage] });
    } else {
      setChatInput('');
    }
    return;
  }
}
  const ticketRequest = question.match(
  /^(?:(?:raise|open|create)\s+(?:a\s+)?(?:support\s+)?ticket|டிக்கெட் உருவாக்கு|टिकट बनाओ)[\s:：,।-]+(.+)$/iu
);

if (ticketRequest) {
  const description = ticketRequest[1].trim().slice(0, 500);
  ticketRequestId.current = randomUUID();
  setTicketDraft(description);

  if (!voice) {
    setChatInput('');
  } else {
    const draftIntro: Record<ChatLanguage, string> = {
      English: 'Here is your support ticket draft.',
      Tamil: 'உங்கள் ஆதரவு கோரிக்கையின் வரைவு இதோ.',
      Hindi: 'यह आपके सहायता अनुरोध का मसौदा है।',
    };

    Speech.speak(`${draftIntro[replyLanguage]} ${description}`, {
      language: speechLocale[replyLanguage],
    });
  }

  return;
}

    const userMessage: ChatMessage = { role: 'user', content: question };
    const nextMessages = [...chatMessages, userMessage];
    setChatMessages(nextMessages);
    if (!voice) setChatInput('');
    setChatLoading(true);

    try {
      const firebaseUser = auth().currentUser;

      if (!firebaseUser) {
      throw new Error('Please sign in again.');
      }

const idToken = await firebaseUser.getIdToken();
      const response = await fetch(`${API_BASE_URL}/api/chat`, {
        method: 'POST',
        headers: {
  'Content-Type': 'application/json',
  Authorization: `Bearer ${idToken}`,
},
        body: JSON.stringify({
  language: replyLanguage,
  messages: nextMessages.slice(-12),
}),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.message || 'The assistant could not reply.');
      }
      if (auth().currentUser?.uid !== firebaseUser.uid) return;

setChatMessages((current) => [
  ...current,
  { role: 'assistant', content: result.reply },
]);

if (voice) {
  Speech.speak(result.reply, { language: speechLocale[replyLanguage] });
}
    } catch (error) {
      Alert.alert(t('chatUnavailable'), t('retry'));
    } finally {
      setChatLoading(false);
    }
  }


  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height' }
      >
        <ScrollView
  style={styles.flex}

/*ticket cards*/
contentContainerStyle={
  step === 'chat'
    ? styles.chatPage
    : step === 'support'
      ? [styles.page, { justifyContent: 'flex-start', padding: 16 }]
      : styles.page
}
  scrollEnabled={step !== 'chat'}
  keyboardShouldPersistTaps="handled"
>
      {step !== 'chat' && (
          <View style={styles.brandRow}>
            <View style={styles.logo}>
              <Text style={styles.logoText}>R</Text>
            </View>
            <Text style={styles.brand}>
              RAMCO <Text style={styles.brandAccent}>PROLINKS</Text>
              <AppLanguageButton />
            </Text>
          </View>
        )}
          {step === 'login' && (
            <View style={styles.card}>
              <Text style={styles.eyebrow}>{t('welcome')}</Text>
              <Text style={styles.title}>{ui('signIntoContinue')}</Text>
              <Text style={styles.description}>
                {ui('connectWithRamcoprolinks')}
              </Text>

              <Pressable
                style={styles.primaryButton}
                onPress={() => setStep('form')}
              >
                <Text style={styles.primaryButtonText}>
                  {labels.otherUser}
                </Text>
              </Pressable>
            </View>
          )}
          {step === 'pdf' && (
  <View style={{ flex: 1 }}>
    <Pressable onPress={() => setStep('home')} style={{ padding: 12 }}>
      <Text>‹ {ui('backToHome')}</Text>
    </Pressable>
    
    <Pressable style={styles.primaryButton} onPress={() => {
  setSelectedPdfId(1); // Use this PDF's actual id from MySQL
  setStep('pdf');
}}>
  <Text style={styles.primaryButtonText}>{ui('downloadPdf')}</Text>
</Pressable>

    <WebView
      style={{ flex: 1 }}
      source={{ uri: `${API_BASE_URL}/pdf-viewer/${selectedPdfId}` }}
      javaScriptEnabled
      domStorageEnabled
    />
  </View>
)}
          {step === 'form' && (
            <View style={styles.card}>
              <Pressable onPress={() => setStep('login')}>
                <Text style={styles.back}>‹ ('Back to Login')</Text>
              </Pressable>

              <Text style={styles.eyebrow}>{t('newUser')}</Text>
              <Text style={styles.title}>{ui('yourDetails')}</Text>
              <Text style={styles.description}>
                {t('enterDetails')}
              </Text>

              <Text style={styles.label}>{ui('name')}</Text>
              <TextInput
                style={styles.input}
                placeholder='Enter your name'
                value={name}
                onChangeText={(value) =>
  setName(value.replace(/[^a-zA-Z\s]/g, ''))
}
              />

              <Text style={styles.label}>{ui('phone')}</Text>
              <TextInput
                style={styles.input}
                placeholder={t('phoneInputHint')}
                keyboardType="phone-pad"
                maxLength={10}
                value={phone}
                onChangeText={(value) =>
                  setPhone(value.replace(/\D/g, ''))
                }
              />

              <Text style={styles.label}>{ui('category')}</Text>
              <Pressable
                style={styles.input}
                onPress={() => setShowCategories(!showCategories)}
              >
                <Text
                  style={
                    category ? styles.inputText : styles.placeholder
                  }
                >
                  {category || 'Select a category'} ▾
                </Text>
              </Pressable>

              {showCategories && (
                <View style={styles.options}>
                  {categories.map((item) => (
                    <Pressable
                      key={item}
                      style={styles.option}
                      onPress={() => {
                        setCategory(item);
                        setShowCategories(false);
                      }}
                    >
                      <Text style={styles.inputText}>{item}</Text>
                    </Pressable>
                  ))}
                </View>
              )}

              <Text style={styles.label}>{ui('pincode')}</Text>
              <TextInput
                style={styles.input}
                placeholder='6-digit pincode'
                keyboardType="number-pad"
                maxLength={6}
                value={pincode}
                onChangeText={(value) =>
                  setPincode(value.replace(/\D/g, ''))
                }
              />

              <Pressable
                style={styles.primaryButton}
                onPress={submitForm}
              >
                <Text style={styles.primaryButtonText}>{ui('submit')}</Text>
              </Pressable>

              <Pressable
                style={styles.secondaryButton}
                onPress={() => {
                  setLoginPhone('');
                  setStep('registered-login');
                }}
              >
                <Text style={styles.secondaryButtonText}>
                  {ui('alreadyRegistered')}
                </Text>
              </Pressable>
            </View>
          )}

          {step === 'otp' && (
            <View style={styles.card}>
              <Pressable onPress={() => setStep('form')}>
                <Text style={styles.back}>‹ ('Back to details')</Text>
              </Pressable>

              <Text style={styles.eyebrow}>{t('phoneVerification')}</Text>
              <Text style={styles.title}>{ui('enterOtp')}</Text>
              <Text style={styles.description}>
                Test OTP: {TEST_OTP}
              </Text>

              <Text style={styles.label}>('OTP')</Text>
              <TextInput
                style={styles.input}
                keyboardType="number-pad"
                maxLength={6}
                value={otp}
                onChangeText={(value) =>
                  setOtp(value.replace(/\D/g, ''))
                }
              />

              <Pressable
                style={styles.primaryButton}
                onPress={verifyRegistrationOtp}
              >
                <Text style={styles.primaryButtonText}>Verify OTP</Text>
              </Pressable>
            </View>
          )}

          {step === 'registered-login' && (
            <View style={styles.card}>
              <Pressable onPress={() => setStep('form')}>
                <Text style={styles.back}>‹ Back to details</Text>
              </Pressable>

              <Text style={styles.title}>Existing user login</Text>
              <Text style={styles.description}>
                {ui('enterYourregisteredPhonenumber')}
              </Text>

              <Text style={styles.label}>Phone number</Text>
              <TextInput
                style={styles.input}
                placeholder="10-digit phone number"
                keyboardType="phone-pad"
                maxLength={10}
                value={loginPhone}
                onChangeText={(value) =>
                  setLoginPhone(value.replace(/\D/g, ''))
                }
              />

              <Pressable
                style={styles.primaryButton}
                onPress={submitExistingLogin}
              >
                <Text style={styles.primaryButtonText}>{ui('continue')}</Text>
              </Pressable>
            </View>
          )}

          {step === 'registered-otp' && (
            <View style={styles.card}>
              <Pressable onPress={() => setStep('registered-login')}>
                <Text style={styles.back}>‹ Back to phone number</Text>
              </Pressable>

              <Text style={styles.title}>{ui('verifyOtp')}</Text>
              <Text style={styles.description}>
                {ui('testOtpFor')} {loginPhone}: {TEST_OTP}
              </Text>

              <Text style={styles.label}>{ui('otpLabel')}</Text>
              <TextInput
                style={styles.input}
                keyboardType="number-pad"
                maxLength={6}
                value={otp}
                onChangeText={(value) =>
                  setOtp(value.replace(/\D/g, ''))
                }
              />

              <Pressable
                style={styles.primaryButton}
                onPress={verifyExistingLoginOtp}
              >
                <Text style={styles.primaryButtonText}>{ui('verifyOtp')}</Text>
              </Pressable>
            </View>
          )}

          <Modal
  visible={popupNotification !== null}
  transparent
  animationType="fade"
  onRequestClose={() => setPopupNotification(null)}
>
  <View
    style={{
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.55)',
      justifyContent: 'center',
      padding: 24,
    }}
  >
    <View
      style={{
        backgroundColor: '#FFFFFF',
        borderRadius: 16,
        padding: 16,
      }}
    >
      {popupNotification?.image_url ? (
        <Image
          source={{ uri: popupNotification.image_url }}
          style={{ width: '100%', height: 180, borderRadius: 10 }}
          resizeMode="cover"
        />
      ) : null}

      <Text style={{ fontSize: 20, fontWeight: '700', marginTop: 12 }}>
        {popupNotification?.title}
      </Text>

      <Text style={{ fontSize: 16, marginTop: 8 }}>
        {popupNotification?.message}
      </Text>

      <Pressable
        style={styles.primaryButton}
        onPress={() => setPopupNotification(null)}
      >
        <Text style={styles.primaryButtonText}>Close</Text>
      </Pressable>
    </View>
  </View>
</Modal>

          {step === 'home' && (
            <>
            <View style={styles.card}>
              <Text style={styles.eyebrow}>RAMCO PROLINKS</Text>
              <Text style={styles.title}>Home</Text>
              <Text style={styles.description}>
              </Text>

             <View style={styles.moduleGrid}>
  <Pressable
    style={styles.moduleButton1}
    onPress={() => {
      setScannedData(null);
      setStep('scan');
    }}
  >
    <Text style={styles.primaryButtonText}>{ui('scanQr')}</Text>
  </Pressable>

  <Pressable
    style={styles.moduleButton2}
    onPress={() => setStep('catalog')}
  >
    <Text style={styles.primaryButtonText}>{ui('ramcoProductCatalog')}</Text>
  </Pressable>
  


<Pressable style={styles.moduleButton4} onPress={() => setStep('pdf')}>
  <Text style={styles.primaryButtonText}>{ui('openProductPdf')}</Text>
</Pressable>

  <Pressable
    style={styles.moduleButton3}
    onPress={() =>
      Alert.alert(
        ui('couponRedemption'),
        ui('couponRedemptionMessage')
      )
    }
  >
    <Text style={styles.primaryButtonText}>{ui('couponRedemption')}</Text>
  </Pressable>

  <Pressable
    style={styles.moduleButton6}
    onPress={() => setStep('chat')}
  >
    <Text style={styles.primaryButtonText}>{ui('aiAssistant')}</Text>
  </Pressable>
</View>

    <Pressable
  style={styles.primaryButton}
  onPress={() => setStep('support')}
>
  <Text style={styles.primaryButtonText}>{ui('mySupportRequests')}</Text>
</Pressable>
    {engineerUid && engineerUid === auth().currentUser?.uid && (
  <Pressable
    style={styles.primaryButton}
    onPress={() => setStep('support-inbox')}
  >
    <Text style={styles.primaryButtonText}>{ui('supportInbox')}</Text>
  </Pressable>
)}
              <Pressable style={styles.moduleButton5} onPress={logOut}>
                <Text style={styles.moduleButton5Text}>{ui('logOut')}</Text>
              </Pressable>
            </View>
            <View style={{ marginTop: 20 }}>
  <Text style={{ fontSize: 20, fontWeight: '700', color: '#102A43' }}>
    {t('notifications')}
  </Text>

  {notifications.length === 0 ? (
    <Text style={{ marginTop: 8 }}>{t('noNotifications')}</Text>
  ) : (
    notifications.map((item) => (
      <View
        key={String(item.id)}
        style={{
          marginTop: 10,
          padding: 12,
          backgroundColor: '#FFFFFF',
          borderRadius: 10,
        }}
      >
        <Text style={{ fontWeight: '700' }}>{item.title}</Text>
        <Text>{item.message}</Text>
        {item.image_url ? (
  <Image
    source={{ uri: item.image_url }}
    style={{ width: '100%', height: 150, borderRadius: 8 }}
    resizeMode="cover"
  />
) : null}

<Text style={{ fontWeight: '700' }}>{item.title}</Text>
<Text>{item.message}</Text>
      </View>
    ))
  )}
</View>
            </>
          )}

          {step === 'support' && (
  <SupportRequests
    apiBaseUrl={API_BASE_URL}
    onBack={() => setStep('home')}
  />
)}

    {step === 'support-inbox' && (
  <SupportInbox
    apiBaseUrl={API_BASE_URL}
    onBack={() => setStep('home')}
  />
)}

          {step === 'chat' && (
              <View style={[styles.card, { flex: 1, minHeight: 0, padding: 12 }]}>
                <Pressable onPress={() => setStep('home')}>
                <Text style={styles.back}>‹ Back to home</Text>
              </Pressable>
              <Text style={styles.eyebrow}>RAMCO PROLINKS</Text>
              <Text style={styles.title}>	{labels.assistant}</Text>
              <Text style={styles.description}>
                {labels.assistantHint}
              </Text>


              <ScrollView
                style={styles.chatHistory}
                contentContainerStyle={styles.chatHistoryContent}
                keyboardShouldPersistTaps="handled"
                nestedScrollEnabled
              >
                {chatMessages.map((message, index) => (
                  <View
                    key={`${index}-${message.role}`}
                    style={[
                      styles.chatBubble,
                      message.role === 'user'
                        ? styles.userChatBubble
                        : styles.assistantChatBubble,
                    ]}
                  >
                    <Text
                      style={[
                        styles.chatMessageText,
                        message.role === 'user' && styles.userChatMessageText,
                      ]}
                    >
                      {message.content}
                    </Text>
                  </View>
                ))}
                {chatLoading && (
                  <Text style={styles.chatWaiting}>Assistant is replying…</Text>
                )}
              </ScrollView>

{ticketDraft !== null && (
  <View style={{ padding: 12, marginBottom: 8 }}>
    <Text style={{ fontWeight: '700', marginBottom: 8 }}>
      Support ticket draft
    </Text>

    <TextInput
      accessibilityLabel="Ticket description"
      style={styles.chatInput}
      value={ticketDraft}
      onChangeText={setTicketDraft}
      editable={!chatLoading}
      multiline
      maxLength={500}
    />

    <Pressable
  accessibilityRole="button"
  hitSlop={4}
  disabled={chatLoading || !chatLanguage || !ticketDraft.trim()}
  onPress={() => {
    if (chatLanguage) void submitTicketDraft(chatLanguage);
  }}
  style={({ pressed }) => [
  styles.primaryButton,
  { alignSelf: 'flex-start', minHeight: 0, paddingVertical: 8, marginTop: 10 },
  (chatLoading || !ticketDraft.trim() || pressed) && { opacity: 0.6 },
]}
>
  <Text>{ui('submitTicket')}</Text>
</Pressable>

    <Pressable
      accessibilityRole="button"
      hitSlop={4}
      onPress={() => setTicketDraft(null)}
      style={({ pressed }) => [
  styles.secondaryButton,
  { alignSelf: 'flex-start', minHeight: 0, paddingVertical: 8, marginTop: 8 },
  pressed && { opacity: 0.7 },
]}
    >
      <Text>{ui('cancelDraft')}</Text>
    </Pressable>
  </View>
)}

<VoiceMessageButton disabled={chatLoading} onVoiceInput={sendChatMessage} />

              <View style={styles.chatComposer}>
                <TextInput
                  style={styles.chatInput}
                  value={chatInput}
                  onChangeText={setChatInput}
                  placeholder={ui('chatPlaceholder')}
                  multiline
                  maxLength={2000}
                  editable={!chatLoading}
                />
                <Pressable
                  style={styles.chatSendButton}
                  onPress={() => sendChatMessage()}
                  disabled={chatLoading || !chatInput.trim()}
                >
                  <Text style={styles.primaryButtonText}>{ui('send')}</Text>
                </Pressable>
              </View>
            </View>
          )}

          {step === 'catalog' && (
  <View style={styles.card}>
    <Pressable onPress={() => setStep('home')}>
      <Text style={styles.back}>‹ {ui('backToHome')}</Text>
    </Pressable>

    <Text style={styles.eyebrow}>RAMCO PROLINKS</Text>
    <Text style={styles.title}>{ui('catalog')}</Text>
    <Text style={styles.description}>
      {t('watchProductVideo')}
    </Text>

    {products.map((product) => (
      <View key={product.id} style={styles.productCard}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Play video for ${product.name}`}
          onPress={() => openProductVideo(product.youtubeUrl)}
        >
          <Image
            source={product.image}
            style={styles.productImage}
            resizeMode="cover"
          />
        </Pressable>

        <Text style={styles.productName}>{ui(product.name)}</Text>
        <Text style={styles.productCategory}>{ui(product.category)}</Text>
        <Text style={styles.productDescription}>{ui(product.description)}</Text>
        <Text style={styles.videoHint}>{ui('tapToWatchVideo')}</Text>
      </View>
    ))}
  </View>
)}
          {step === 'scan' && (
            <View style={styles.card}>
              <Pressable onPress={() => setStep('home')}>
                <Text style={styles.back}>‹ {ui('backToHome')}</Text>
              </Pressable>

              <Text style={styles.title}>{ui('scanQr')}</Text>

              {!cameraPermission?.granted ? (
                <Pressable
                  style={styles.primaryButton}
                  onPress={requestCameraPermission}
                >
                  <Text style={styles.primaryButtonText}>
                    Allow camera access
                  </Text>
                </Pressable>
              ) : (
                <>
                  <CameraView
                    style={styles.camera}
                    barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                    onBarcodeScanned={
                      scannedData
                        ? undefined
                        : ({ data }) => handleQrScanned(data)
                    }
                  />

                  {scannedData && (
                    <Pressable
                      style={styles.primaryButton}
                      onPress={() => setScannedData(null)}
                    >
                      <Text style={styles.primaryButtonText}>
                        Scan another QR code
                      </Text>
                    </Pressable>
                  )}
                </>
              )}
            </View>
          )}

          <Text style={styles.footer}>RAMCO PROLINKS</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: { flex: 1, backgroundColor: '#F4F7FB' },
  page: { flexGrow: 1, padding: 24, justifyContent: 'center' },
  chatPage: {
  flex: 1,
  paddingHorizontal: 12,
  paddingVertical: 6,
},
  brandRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 28 },
  logo: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: '#0B2545',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 11,
  },
  logoText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  brand: {
    color: '#e11991',
    fontSize: 26,
    fontWeight: '800',
    letterSpacing: 1,
  },
  brandAccent: { color: '#E87524' },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 22,
    padding: 24,
    shadowColor: '#768898',
    shadowOpacity: 0.08,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  eyebrow: {
    color: '#E87524',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.4,
    marginBottom: 8,
  },
  title: {
    color: '#0B2545',
    fontSize: 27,
    fontWeight: '800',
    marginBottom: 8,
  },
  description: {
    color: '#68788A',
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 24,
  },
  label: {
    color: '#243B53',
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 8,
    marginTop: 14,
  },
  input: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: '#D9E2EC',
    borderRadius: 12,
    paddingHorizontal: 14,
    justifyContent: 'center',
    color: '#102A43',
    fontSize: 15,
    backgroundColor: '#FFFFFF',
  },
  inputText: { color: '#102A43', fontSize: 15 },
  placeholder: { color: '#8293A5', fontSize: 15 },
  options: {
    borderWidth: 1,
    borderColor: '#D9E2EC',
    borderRadius: 12,
    marginTop: 5,
    overflow: 'hidden',
  },
  option: {
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#EDF1F5',
  },
  primaryButton: {
    minHeight: 52,
    backgroundColor: '#0B2545',
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 24,
    paddingHorizontal: 12,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  moduleButton5: {
    minHeight: 50,
    padding: 12,
    backgroundColor: '#201818',
    borderWidth: 1,
    borderColor: '#5b5d5f',
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
    paddingHorizontal: 12,
  },
  moduleButton5Text: {
    color: '#edeeef',
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  back: {
    color: '#52677D',
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 22,
  },
  camera: {
    width: '100%',
    height: 350,
    marginTop: 16,
    overflow: 'hidden',
    borderRadius: 12,
  },
  footer: {
    color: '#9AA9B8',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 2,
    textAlign: 'center',
    marginTop: 24,
  },
  productCard: {
  borderWidth: 1,
  borderColor: '#D9E2EC',
  borderRadius: 12,
  padding: 12,
  marginTop: 14,
  backgroundColor: '#FFFFFF',
},
productImage: {
  width: '100%',
  height: 190,
  borderRadius: 9,
  backgroundColor: '#EDF1F5',
},
productName: {
  color: '#0B2545',
  fontSize: 17,
  fontWeight: '700',
  marginTop: 12,
},
productCategory: {
  color: '#E87524',
  fontSize: 13,
  fontWeight: '600',
  marginTop: 5,
},
productDescription: {
  color: '#68788A',
  fontSize: 14,
  marginTop: 5,
},
videoHint: {
  color: '#52677D',
  fontSize: 13,
  marginTop: 8,
},
moduleGrid: {
  flexDirection: 'row',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  marginTop: 8,
},
chatHistory: {
  flexGrow: 0,
  maxHeight: 300,
  marginTop: 12,
  borderWidth: 1,
  borderColor: '#D9E2EC',
  borderRadius: 12,
},
chatHistoryContent: {
  padding: 12,
},
chatBubble: {
  maxWidth: '88%',
  padding: 11,
  borderRadius: 12,
  marginBottom: 10,
},
userChatBubble: {
  alignSelf: 'flex-end',
  backgroundColor: '#0B2545',
},
assistantChatBubble: {
  alignSelf: 'flex-start',
  backgroundColor: '#EDF1F5',
},
chatMessageText: {
  color: '#102A43',
  fontSize: 15,
},
userChatMessageText: {
  color: '#FFFFFF',
},
chatWaiting: {
  color: '#68788A',
  marginBottom: 8,
},
chatComposer: {
  flexDirection: 'row',
  alignItems: 'flex-end',
  marginTop: 10,
},
chatInput: {
  flex: 1,
  minHeight: 48,
  maxHeight: 110,
  borderWidth: 1,
  borderColor: '#D9E2EC',
  borderRadius: 12,
  paddingHorizontal: 12,
  paddingVertical: 10,
  color: '#102A43',
},
chatSendButton: {
  minHeight: 48,
  paddingHorizontal: 16,
  marginLeft: 8,
  borderRadius: 12,
  backgroundColor: '#0B2545',
  alignItems: 'center',
  justifyContent: 'center',
},
moduleButton1: {
  width: '48%',
  aspectRatio: 1,
  backgroundColor: '#9c8821',
  borderRadius: 20,
  alignItems: 'center',
  justifyContent: 'center',
  padding: 12,
  marginBottom: 12,
},
moduleButton2: {
  width: '48%',
  aspectRatio: 1,
  backgroundColor: '#0B2545',
  borderRadius: 20,
  alignItems: 'center',
  justifyContent: 'center',
  padding: 12,
  marginBottom: 12,
},
moduleButton3: {
  width: '48%',
  aspectRatio: 1,
  backgroundColor: '#E87524',
  borderRadius: 20,
  alignItems: 'center',
  justifyContent: 'center',
  padding: 12,
  marginBottom: 12,
},
moduleButton4: {
  width: '48%',
  aspectRatio: 1,
  backgroundColor: '#d31c50',
  borderRadius: 20,
  alignItems: 'center',
  justifyContent: 'center',
  padding: 12,
  marginBottom: 12,
},
moduleButton6: {
  width: '100%',
  minHeight: 54,
  backgroundColor: '#6B4EFF',
  borderRadius: 16,
  alignItems: 'center',
  justifyContent: 'center',
  padding: 12,
  marginBottom: 12,
},

  secondaryButton: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: '#102A43',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    marginTop: 12,
    backgroundColor: '#FFFFFF',
  },
  secondaryButtonText: {
    color: '#0b0c0c',
    fontSize: 15,
    fontWeight: '700',
  }

});
