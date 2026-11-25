import SupportRequests from '../components/SupportRequests';
import SupportInbox from '../components/SupportInbox';
import type { FirebaseAuthTypes } from '@react-native-firebase/auth';
import auth from '@react-native-firebase/auth';
import { CameraView, useCameraPermissions } from 'expo-camera';
import Constants from 'expo-constants';
import { File, Paths } from 'expo-file-system';
import * as FileSystem from 'expo-file-system/legacy';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import * as Sharing from 'expo-sharing';
import { useEffect, useState } from 'react';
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
    name: 'Ramco Product 1',
    category: 'Cement',
    description: 'Ramco Supercrete',
    image: require('../../assets/images/products/ramco-product-1.webp'),
    youtubeUrl: 'https://youtu.be/VndIDutNkGM?si=FUASS4Fnx96Dt1ZN',
  },
  {
    id: '2',
    name: 'Ramco Product 2',
    category: 'Cement',
    description: 'Ramco Supergrade',
    image: require('../../assets/images/products/ramco-product-2.webp'),
    youtubeUrl: 'https://youtu.be/hZMeaVp7meo?si=CYl-TjEyF06UIKT5',
  },
  {
    id: '3',
    name: 'Ramco Product 3',
    category: 'Construction',
    description: 'Ramco Superfine EFC',
    image: require('../../assets/images/products/ramco-product-3.webp'),
    youtubeUrl: 'https://youtu.be/G87ImqxUIoA?si=98CAO3wqb_fqsWPK',
  },
];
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
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([LANGUAGE_PROMPT]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatLanguage, setChatLanguage] = useState<ChatLanguage | null>(null);
  const [registrationConfirmation, setRegistrationConfirmation] =
  useState<FirebaseAuthTypes.ConfirmationResult | null>(null);
  const [loginConfirmation, setLoginConfirmation] =
  useState<FirebaseAuthTypes.ConfirmationResult | null>(null);
  const [engineerUid, setEngineerUid] = useState<string | null>(null);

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
    setChatMessages([WELCOME_MESSAGE]);
    setChatInput('');
  }
}, [step, activePhone]);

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
      Alert.alert(
        'Check your phone number',
        'Enter a valid 10-digit phone number.'
      );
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
        text: 'Continue',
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
  setChatMessages([WELCOME_MESSAGE]);
  setChatInput('');
  setChatLanguage(null);
}

async function openHomeWithNotifications(phoneNumber: string) {
  setActivePhone(phoneNumber);
  resetChat();
  setStep('home');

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

  async function sendChatMessage() {
    const question = chatInput.trim();
    if (!question || chatLoading) return;

    if (!chatLanguage) {
  const choices: Record<string, ChatLanguage> = {
    english: 'English',
    tamil: 'Tamil',
    'தமிழ்': 'Tamil',
    hindi: 'Hindi',
    'हिंदी': 'Hindi',
    'हिन्दी': 'Hindi',
  };

  const selected = choices[question.toLowerCase()];

  if (!selected) {
    Alert.alert('Choose a language', 'Type English, தமிழ், or हिन्दी.');
    return;
  }

  const greeting: Record<ChatLanguage, string> = {
    English: 'I’ll reply in English. How can I help you?',
    Tamil: 'நான் தமிழில் பதிலளிப்பேன். உங்களுக்கு எப்படி உதவலாம்?',
    Hindi: 'मैं हिंदी में जवाब दूँगा। मैं आपकी कैसे मदद कर सकता हूँ?',
  };

  setChatLanguage(selected);
  setChatInput('');
  setChatMessages((current) => [
    ...current,
    { role: 'user', content: question },
    { role: 'assistant', content: greeting[selected] },
  ]);
  return;
}

    if (!chatLanguage) {
  const selected = readChatLanguage(question);
  setChatInput('');

  setChatMessages((current) => [
    ...current,
    { role: 'user', content: question },
    {
      role: 'assistant',
      content: selected
        ? LANGUAGE_GREETING[selected]
        : 'Please type English, தமிழ், or हिंदी to start.',
    },
  ]);

  if (selected) setChatLanguage(selected);
  return;
}

    const userMessage: ChatMessage = { role: 'user', content: question };
    const nextMessages = [...chatMessages, userMessage];
    setChatMessages(nextMessages);
    setChatInput('');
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
  language: chatLanguage,
  messages: nextMessages.slice(-12),
}),
      });
      const result = await response.json();
      if (!response.ok) {
        throw new Error(result.message || 'The assistant could not reply.');
      }
      setChatMessages((current) => [
        ...current,
        { role: 'assistant', content: result.reply },
      ]);
    } catch (error) {
      Alert.alert(
        'Chat unavailable',
        error instanceof Error ? error.message : 'Please try again.'
      );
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
  contentContainerStyle={step === 'chat' ? styles.chatPage : styles.page}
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
            </Text>
          </View>
        )}
          {step === 'login' && (
            <View style={styles.card}>
              <Text style={styles.eyebrow}>WELCOME</Text>
              <Text style={styles.title}>Sign in to continue</Text>
              <Text style={styles.description}>
                Connect with Ramco Prolinks.
              </Text>

              <Pressable
                style={styles.primaryButton}
                onPress={() => setStep('form')}
              >
                <Text style={styles.primaryButtonText}>
                  Other Ramco User
                </Text>
              </Pressable>
            </View>
          )}
          {step === 'pdf' && (
  <View style={{ flex: 1 }}>
    <Pressable onPress={() => setStep('home')} style={{ padding: 12 }}>
      <Text>‹ Back to Home</Text>
    </Pressable>
    
    <Pressable style={styles.primaryButton} onPress={() => {
  setSelectedPdfId(1); // Use this PDF's actual id from MySQL
  setStep('pdf');
}}>
  <Text style={styles.primaryButtonText}>Download PDF</Text>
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
                <Text style={styles.back}>‹ Back to login</Text>
              </Pressable>

              <Text style={styles.eyebrow}>NEW USER</Text>
              <Text style={styles.title}>Your details</Text>
              <Text style={styles.description}>
                Enter your information to continue.
              </Text>

              <Text style={styles.label}>Name</Text>
              <TextInput
                style={styles.input}
                placeholder="Enter your name"
                value={name}
                onChangeText={(value) =>
  setName(value.replace(/[^a-zA-Z\s]/g, ''))
}
              />

              <Text style={styles.label}>Phone number</Text>
              <TextInput
                style={styles.input}
                placeholder="10-digit phone number"
                keyboardType="phone-pad"
                maxLength={10}
                value={phone}
                onChangeText={(value) =>
                  setPhone(value.replace(/\D/g, ''))
                }
              />

              <Text style={styles.label}>Category</Text>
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

              <Text style={styles.label}>Pincode</Text>
              <TextInput
                style={styles.input}
                placeholder="6-digit pincode"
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
                <Text style={styles.primaryButtonText}>Submit</Text>
              </Pressable>

              <Pressable
                style={styles.secondaryButton}
                onPress={() => {
                  setLoginPhone('');
                  setStep('registered-login');
                }}
              >
                <Text style={styles.secondaryButtonText}>
                  Already registered? Log in
                </Text>
              </Pressable>
            </View>
          )}

          {step === 'otp' && (
            <View style={styles.card}>
              <Pressable onPress={() => setStep('form')}>
                <Text style={styles.back}>‹ Back to details</Text>
              </Pressable>

              <Text style={styles.eyebrow}>PHONE VERIFICATION</Text>
              <Text style={styles.title}>Enter your OTP</Text>
              <Text style={styles.description}>
                Test OTP: {TEST_OTP}
              </Text>

              <Text style={styles.label}>OTP</Text>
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
                Enter your registered phone number.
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
                <Text style={styles.primaryButtonText}>Continue</Text>
              </Pressable>
            </View>
          )}

          {step === 'registered-otp' && (
            <View style={styles.card}>
              <Pressable onPress={() => setStep('registered-login')}>
                <Text style={styles.back}>‹ Back to phone number</Text>
              </Pressable>

              <Text style={styles.title}>Verify your OTP</Text>
              <Text style={styles.description}>
                Test OTP for {loginPhone}: {TEST_OTP}
              </Text>

              <Text style={styles.label}>OTP</Text>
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
                <Text style={styles.primaryButtonText}>Verify OTP</Text>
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
    <Text style={styles.primaryButtonText}>Scan QR</Text>
  </Pressable>

  <Pressable
    style={styles.moduleButton2}
    onPress={() => setStep('catalog')}
  >
    <Text style={styles.primaryButtonText}>Ramco Product Catalog</Text>
  </Pressable>
  


<Pressable style={styles.moduleButton4} onPress={() => setStep('pdf')}>
  <Text style={styles.primaryButtonText}>Open Product PDF</Text>
</Pressable>

  <Pressable
    style={styles.moduleButton3}
    onPress={() =>
      Alert.alert(
        'Coupon Redemption',
        'Coupon redemption will be added next.'
      )
    }
  >
    <Text style={styles.primaryButtonText}>Coupon Redemption</Text>
  </Pressable>

  <Pressable
    style={styles.moduleButton6}
    onPress={() => setStep('chat')}
  >
    <Text style={styles.primaryButtonText}>AI Assistant</Text>
  </Pressable>
</View>

    <Pressable
  style={styles.primaryButton}
  onPress={() => setStep('support')}
>
  <Text style={styles.primaryButtonText}>My Support Requests</Text>
</Pressable>
    {engineerUid && engineerUid === auth().currentUser?.uid && (
  <Pressable
    style={styles.primaryButton}
    onPress={() => setStep('support-inbox')}
  >
    <Text style={styles.primaryButtonText}>Support Inbox</Text>
  </Pressable>
)}
              <Pressable style={styles.moduleButton5} onPress={logOut}>
                <Text style={styles.moduleButton5Text}>Log out</Text>
              </Pressable>
            </View>
            <View style={{ marginTop: 20 }}>
  <Text style={{ fontSize: 20, fontWeight: '700', color: '#102A43' }}>
    Notifications
  </Text>

  {notifications.length === 0 ? (
    <Text style={{ marginTop: 8 }}>No notifications yet.</Text>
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
              <Text style={styles.title}>AI Assistant</Text>
              <Text style={styles.description}>
                Ask a question about Ramco Prolinks.
              </Text>
            
            {!chatLanguage ? (
  <View>
    <Text>Welcome! Which language would you like to use?</Text>

    {(['English', 'Tamil', 'Hindi'] as ChatLanguage[]).map((language) => (
      <Pressable
        key={language}
        style={styles.primaryButton}
        onPress={() => setChatLanguage(language)}
      >
        <Text style={styles.primaryButtonText}>{language}</Text>
      </Pressable>
    ))}
  </View>
) : (
  <>
    {/* Put the existing chat-history ScrollView and message box here */}
  </>
)}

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

              <View style={styles.chatComposer}>
                <TextInput
                  style={styles.chatInput}
                  value={chatInput}
                  onChangeText={setChatInput}
                  placeholder="Type your question"
                  multiline
                  maxLength={2000}
                  editable={!chatLoading}
                />
                <Pressable
                  style={styles.chatSendButton}
                  onPress={sendChatMessage}
                  disabled={chatLoading || !chatInput.trim()}
                >
                  <Text style={styles.primaryButtonText}>Send</Text>
                </Pressable>
              </View>
            </View>
          )}

          {step === 'catalog' && (
  <View style={styles.card}>
    <Pressable onPress={() => setStep('home')}>
      <Text style={styles.back}>‹ Back to home</Text>
    </Pressable>

    <Text style={styles.eyebrow}>RAMCO PROLINKS</Text>
    <Text style={styles.title}>Product Catalog</Text>
    <Text style={styles.description}>
      Tap a product image to watch its video.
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

        <Text style={styles.productName}>{product.name}</Text>
        <Text style={styles.productCategory}>{product.category}</Text>
        <Text style={styles.productDescription}>{product.description}</Text>
        <Text style={styles.videoHint}>Tap the image to watch the video</Text>
      </View>
    ))}
  </View>
)}
          {step === 'scan' && (
            <View style={styles.card}>
              <Pressable onPress={() => setStep('home')}>
                <Text style={styles.back}>‹ Back to home</Text>
              </Pressable>

              <Text style={styles.title}>Scan QR Code</Text>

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
  flex: 1,
minHeight: 0,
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
