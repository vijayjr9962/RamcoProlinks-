import {
  createContext,
  useContext,
  useState,
  type ReactNode,
} from 'react';
import { Modal, Pressable, Text, View } from 'react-native';

export type AppLanguage = 'English' | 'Tamil' | 'Hindi';

const languageNames = {
  English: 'English',
  Tamil: 'தமிழ்',
  Hindi: 'हिन्दी',
} satisfies Record<AppLanguage, string>;

const languagePrompt = {
  English: 'Choose app language',
  Tamil: 'செயலியின் மொழியைத் தேர்ந்தெடுக்கவும்',
  Hindi: 'ऐप की भाषा चुनें',
} satisfies Record<AppLanguage, string>;

const LanguageContext = createContext<{
  language: AppLanguage;
  setLanguage: (language: AppLanguage) => void;
} | null>(null);

export function AppLanguageProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState<AppLanguage>('English');

  return (
    <LanguageContext.Provider value={{ language, setLanguage }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useAppLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('AppLanguageProvider is missing.');
  return context;
}

const SHARED_TEXT = {
  home: ['Home', 'முகப்பு', 'होम'],
  explore: ['Explore', 'ஆராயுங்கள்', 'देखें'],
  backHome: ['‹ Back to home', '‹ முகப்புக்குத் திரும்பு', '‹ होम पर वापस जाएँ'],
  myRequests: ['My Requests', 'எனது கோரிக்கைகள்', 'मेरे अनुरोध'],
  supportInbox: ['Support Inbox', 'உதவிக் கோரிக்கைகள்', 'सहायता अनुरोध'],
  noRequests: ['You have no support requests yet.', 'உங்களிடம் இன்னும் உதவிக் கோரிக்கைகள் இல்லை.', 'आपका अभी कोई सहायता अनुरोध नहीं है।'],
  received: ['Opened', 'திறக்கப்பட்டது', 'खोला गया'],
  in_progress: ['In progress', 'செயல்பாட்டில் உள்ளது', 'कार्य जारी है'],
  resolved: ['Resolved', 'தீர்க்கப்பட்டது', 'हल हो गया'],
  waitingForReview: ['Waiting for review', 'பரிசீலனைக்காகக் காத்திருக்கிறது', 'समीक्षा की प्रतीक्षा है'],
  assignedToYou: ['Assigned to you', 'உங்களுக்கு ஒதுக்கப்பட்டது', 'आपको सौंपा गया'],
    raiseRequest: ['+ Raise a request', '+ கோரிக்கையை உருவாக்கவும்', '+ नया अनुरोध बनाएँ'],
  whichModule: ['1. Which module needs help?', '1. எந்தப் பகுதியில் உதவி தேவை?', '1. किस सुविधा में मदद चाहिए?'],
  whatHappened: ['2. What happened?', '2. என்ன நடந்தது?', '2. क्या हुआ?'],
  describeIssue: ['Describe your issue (required)', 'சிக்கலை விவரிக்கவும் (கட்டாயம்)', 'समस्या बताएँ (ज़रूरी)'],
  extraRemarks: ['Additional remarks (optional)', 'கூடுதல் குறிப்புகள் (விருப்பம்)', 'अतिरिक्त टिप्पणी (वैकल्पिक)'],
  supportHint: ['Tell the support team what happened', 'என்ன நடந்தது என்பதை உதவிக் குழுவிடம் தெரிவிக்கவும்', 'सहायता टीम को बताएँ कि क्या हुआ'],
  submitting: ['Submitting…', 'சமர்ப்பிக்கப்படுகிறது…', 'जमा किया जा रहा है…'],
  submitRequest: ['Submit request', 'கோரிக்கையைச் சமர்ப்பிக்கவும்', 'अनुरोध जमा करें'],
  cancel: ['Cancel', 'ரத்து செய்யவும்', 'रद्द करें'],
  resolutionRemark: ['Resolution remark (visible to the user)', 'தீர்வுக் குறிப்பு (பயனருக்குத் தெரியும்)', 'समाधान की टिप्पणी (उपयोगकर्ता इसे देख सकता है)'],
  resolutionHint: ['Explain what you did to resolve this issue', 'சிக்கலை எப்படித் தீர்த்தீர்கள் என்பதை விவரிக்கவும்', 'बताएँ कि आपने समस्या कैसे हल की'],
  takeRequest: ['Take request', 'கோரிக்கையை ஏற்கவும்', 'अनुरोध स्वीकार करें'],
  markCompleted: ['Mark completed', 'முடிந்ததாகக் குறிக்கவும்', 'पूरा हुआ चिह्नित करें'],
  recordVoice: ['Record voice message', 'குரல் செய்தியைப் பதிவு செய்யவும்', 'आवाज़ रिकॉर्ड करें'],
  stopRecording: ['Stop recording', 'பதிவை நிறுத்தவும்', 'रिकॉर्डिंग रोकें'],
  voiceRecorded: ['Voice message recorded.', 'குரல் செய்தி பதிவு செய்யப்பட்டது.', 'आवाज़ रिकॉर्ड हो गई।'],
  microphoneNeeded: ['Microphone access needed', 'மைக்ரோஃபோன் அனுமதி தேவை', 'माइक्रोफ़ोन की अनुमति चाहिए'],
  microphoneHint: ['Allow microphone access to record a voice message.', 'குரல் செய்தியைப் பதிவு செய்ய மைக்ரோஃபோனை அனுமதிக்கவும்.', 'आवाज़ रिकॉर्ड करने के लिए माइक्रोफ़ोन की अनुमति दें।'],
  additionalRemarks: ['Additional remarks', 'கூடுதல் குறிப்புகள்', 'अतिरिक्त टिप्पणियाँ'],
    welcome: ['Welcome', 'வரவேற்கிறோம்', 'स्वागत है'],
  newUser: ['New user', 'புதிய பயனர்', 'नया उपयोगकर्ता'],
  phoneVerification: ['Phone verification', 'தொலைபேசி சரிபார்ப்பு', 'फ़ोन सत्यापन'],
  enterDetails: ['Enter your information to continue.', 'தொடர உங்கள் விவரங்களை உள்ளிடவும்.', 'जारी रखने के लिए अपना विवरण दर्ज करें।'],
  phoneInputHint: ['10-digit phone number', '10 இலக்கத் தொலைபேசி எண்', '10 अंकों का फ़ोन नंबर'],
  notifications: ['Notifications', 'அறிவிப்புகள்', 'सूचनाएँ'],
  noNotifications: ['No notifications yet.', 'இன்னும் அறிவிப்புகள் இல்லை.', 'अभी कोई सूचना नहीं है।'],
  watchProductVideo: ['Tap a product image to watch its video.', 'காணொளியைப் பார்க்க தயாரிப்பின் படத்தைத் தட்டவும்.', 'वीडियो देखने के लिए उत्पाद की तस्वीर पर टैप करें।'],
  exploreIntro: [
    'From Home, you can scan QR codes, browse products, open product PDFs, and get support.',
    'முகப்பிலிருந்து QR குறியீடுகளை ஸ்கேன் செய்யலாம், தயாரிப்புகளைப் பார்க்கலாம், தயாரிப்பு PDF கோப்புகளைத் திறக்கலாம், உதவி பெறலாம்.',
    'होम से आप QR कोड स्कैन कर सकते हैं, उत्पाद देख सकते हैं, उनकी PDF खोल सकते हैं और सहायता पा सकते हैं।'  ],
    checkPhone: ['Check your phone number', 'தொலைபேசி எண்ணைச் சரிபார்க்கவும்', 'अपना फ़ोन नंबर जाँचें'],
  invalidPhone: ['Enter a valid 10-digit phone number.', 'சரியான 10 இலக்கத் தொலைபேசி எண்ணை உள்ளிடவும்.', 'सही 10 अंकों का फ़ोन नंबर दर्ज करें।'],
  loginFailed: ['Login failed', 'உள்நுழைய முடியவில்லை', 'लॉग इन नहीं हो सका'],
  loginSuccess: ['Login successful', 'உள்நுழைவு வெற்றியடைந்தது', 'लॉग इन हो गया'],
  welcomeBack: ['Welcome back.', 'மீண்டும் வரவேற்கிறோம்.', 'वापसी पर स्वागत है।'],
  chatUnavailable: ['Chat unavailable', 'உரையாடல் கிடைக்கவில்லை', 'चैट उपलब्ध नहीं है'],
  microphoneUnavailable: ['Microphone unavailable', 'மைக்ரோஃபோன் கிடைக்கவில்லை', 'माइक्रोफ़ोन उपलब्ध नहीं है'],
  retry: ['Please try again.', 'மீண்டும் முயற்சி செய்யவும்.', 'कृपया फिर से कोशिश करें।'],
} as const;

const TEXT_COLUMN = { English: 0, Tamil: 1, Hindi: 2 } as const;

export function useAppText() {
  const { language } = useAppLanguage();

  return (key: keyof typeof SHARED_TEXT) =>
    SHARED_TEXT[key][TEXT_COLUMN[language]];
}

const SUPPORT_LABELS: Partial<Record<string, readonly [string, string, string]>> = {
  qr_scan: ['Scan QR', 'QR குறியீட்டை ஸ்கேன் செய்யவும்', 'QR कोड स्कैन करें'],
  product_catalog: ['Product catalog', 'தயாரிப்புப் பட்டியல்', 'उत्पाद सूची'],
  product_pdf: ['Product PDF', 'தயாரிப்பு PDF', 'उत्पाद की PDF'],
  coupon_redemption: ['Coupon redemption', 'கூப்பன் பயன்பாடு', 'कूपन रिडेम्प्शन'],
  other: ['Other issue', 'பிற சிக்கல்', 'अन्य समस्या'],
  other_issue: ['Other issue', 'பிற சிக்கல்', 'अन्य समस्या'],
  camera_not_opening: ['Camera does not open', 'கேமரா திறக்கவில்லை', 'कैमरा नहीं खुलता'],
  qr_not_recognized: ['QR code is not recognized', 'QR குறியீட்டை அடையாளம் காண முடியவில்லை', 'QR कोड पहचाना नहीं गया'],
  catalog_not_loading: ['Catalog does not load', 'தயாரிப்புப் பட்டியல் ஏற்றப்படவில்லை', 'उत्पाद सूची लोड नहीं हो रही'],
  product_missing: ['A product is missing', 'ஒரு தயாரிப்பு பட்டியலில் இல்லை', 'एक उत्पाद सूची में नहीं है'],
  pdf_not_opening: ['PDF does not open', 'PDF திறக்கவில்லை', 'PDF नहीं खुल रही'],
  download_failed: ['Download failed', 'பதிவிறக்கம் தோல்வியடைந்தது', 'डाउनलोड विफल रहा'],
  coupon_rejected: ['Coupon was rejected', 'கூப்பன் நிராகரிக்கப்பட்டது', 'कूपन अस्वीकार हो गया'],
  redemption_pending: ['Redemption is pending', 'கூப்பன் பயன்பாடு நிலுவையில் உள்ளது', 'कूपन रिडेम्प्शन लंबित है'],
};

export function useSupportLabel() {
  const { language } = useAppLanguage();

  return (code: string) =>
    SUPPORT_LABELS[code]?.[TEXT_COLUMN[language]] ?? code.replace(/_/g, ' ');
}

export function AppLanguageButton() {
  const { language, setLanguage } = useAppLanguage();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={languagePrompt[language]}
        onPress={() => setOpen(true)}
        style={{ marginLeft: 'auto', padding: 12 }}
      >
        <Text style={{ fontSize: 22 }}>🌐</Text>
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <Pressable
          onPress={() => setOpen(false)}
          style={{
            flex: 1,
            alignItems: 'flex-end',
            paddingTop: 64,
            paddingHorizontal: 16,
            backgroundColor: '#00000055',
          }}
        >
          <View style={{ minWidth: 180, borderRadius: 12, backgroundColor: '#fff' }}>
            {(Object.keys(languageNames) as AppLanguage[]).map((option) => (
              <Pressable
                key={option}
                accessibilityRole="radio"
                accessibilityState={{ checked: option === language }}
                onPress={() => {
                  setLanguage(option);
                  setOpen(false);
                }}
                style={{ padding: 14 }}
              >
                <Text style={{ color: '#12395A' }}>
                  {languageNames[option]}{option === language ? ' ✓' : ''}
                </Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}