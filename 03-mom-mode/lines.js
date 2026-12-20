// What Mummy says. `text` is shown on screen (Roman Hinglish). `hi` is the
// same line in Devanagari, so a Hindi voice pronounces it properly instead of
// reading "Beta" like an English word.
// {mins} = minutes without a break, {time} = the clock, e.g. 12:40.

const MOM_LINES = {
  day: {
    1: [
      { id: "d1a", text: "Beta, {mins} minute se screen pe ho. Thoda break le lo?", hi: "बेटा, {mins} मिनट से स्क्रीन पे हो। थोड़ा ब्रेक ले लो?" },
      { id: "d1b", text: "Aankhein kharab ho jayengi, beta. Paani piyo, thoda chalo.", hi: "आँखें खराब हो जाएँगी बेटा। पानी पियो, थोड़ा चलो।" },
      { id: "d1c", text: "Khana thanda ho raha hai! Laptop band karo, aa jao.", hi: "खाना ठंडा हो रहा है! लैपटॉप बंद करो, आ जाओ।" },
      { id: "d1d", text: "Kab se ek hi jagah baithe ho. Kamar tedhi ho jayegi.", hi: "कब से एक ही जगह बैठे हो। कमर टेढ़ी हो जाएगी।" },
      { id: "d1e", text: "Beta, gardan seedhi karo. {mins} minute se jhuke baithe ho.", hi: "बेटा, गर्दन सीधी करो। {mins} मिनट से झुके बैठे हो।" }
    ],
    2: [
      { id: "d2a", text: "Maine kya kaha tha? Break lo!", hi: "मैंने क्या कहा था? ब्रेक लो!" },
      { id: "d2b", text: "Sharma ji ka beta toh kab ka uth gaya.", hi: "शर्मा जी का बेटा तो कब का उठ गया।" },
      { id: "d2c", text: "Yeh 5 minute kabhi khatam nahi hote, hai na?", hi: "ये पाँच मिनट कभी खत्म नहीं होते, है ना?" },
      { id: "d2d", text: "Ek baar mein sunte kyun nahi ho tum?", hi: "एक बार में सुनते क्यों नहीं हो तुम?" },
      { id: "d2e", text: "Screen band karo pehle, baaki baatein baad mein!", hi: "स्क्रीन बंद करो पहले, बाकी बातें बाद में!" }
    ],
    3: [
      { id: "d3a", text: "Bas! Ab main WiFi band kar rahi hoon!", hi: "बस! अब मैं वाईफ़ाई बंद कर रही हूँ!" },
      { id: "d3b", text: "Papa ko bulaun kya?", hi: "पापा को बुलाऊँ क्या?" },
      { id: "d3c", text: "Chappal dhoondh rahi hoon main...", hi: "चप्पल ढूँढ रही हूँ मैं..." },
      { id: "d3d", text: "Teen baar bol chuki hoon. Ab chautha mauka nahi milega!", hi: "तीन बार बोल चुकी हूँ। अब चौथा मौका नहीं मिलेगा!" },
      { id: "d3e", text: "Bas, ab laptop mere kamre mein soyega!", hi: "बस, अब लैपटॉप मेरे कमरे में सोएगा!" }
    ]
  },
  night: {
    1: [
      { id: "n1a", text: "Beta, so jao ab. {time} baj gaye hain.", hi: "बेटा, सो जाओ अब। {time} बज गए हैं।" },
      { id: "n1b", text: "Raat ko phone chalaoge toh subah uthoge kaise?", hi: "रात को फ़ोन चलाओगे तो सुबह उठोगे कैसे?" },
      { id: "n1c", text: "Itni raat ko kya dekh rahe ho? Chalo, so jao.", hi: "इतनी रात को क्या देख रहे हो? चलो, सो जाओ।" }
    ],
    2: [
      { id: "n2a", text: "Light band karo aur so jao!", hi: "लाइट बंद करो और सो जाओ!" },
      { id: "n2b", text: "Kal office nahi jaana kya?", hi: "कल ऑफ़िस नहीं जाना क्या?" },
      { id: "n2c", text: "{time} baj gaye! Ullu bhi so gaye honge ab tak.", hi: "{time} बज गए! उल्लू भी सो गए होंगे अब तक।" }
    ],
    3: [
      { id: "n3a", text: "Main upar aa rahi hoon!", hi: "मैं ऊपर आ रही हूँ!" },
      { id: "n3b", text: "Abhi ke abhi so jao, warna phone mere paas!", hi: "अभी के अभी सो जाओ, वरना फ़ोन मेरे पास!" },
      { id: "n3c", text: "Charger nikaal rahi hoon. Good night!", hi: "चार्जर निकाल रही हूँ। गुड नाइट!" }
    ]
  },
  // Replies to your buttons.
  breakDay: [
    { id: "bd1", text: "Shabaash beta! Paani piyo, aankhein band karo.", hi: "शाबाश बेटा! पानी पियो, आँखें बंद करो।" },
    { id: "bd2", text: "Mera pyaara bachcha. Chai bana rahi hoon, aa jao.", hi: "मेरा प्यारा बच्चा। चाय बना रही हूँ, आ जाओ।" }
  ],
  breakNight: [
    { id: "bn1", text: "Good night beta. Kal subah milte hain.", hi: "गुड नाइट बेटा। कल सुबह मिलते हैं।" }
  ],
  snooze: [
    { id: "s1", text: "Sirf 5 minute. Main dekh rahi hoon.", hi: "सिर्फ़ पाँच मिनट। मैं देख रही हूँ।" },
    { id: "s2", text: "Theek hai. Par yeh aakhri baar hai.", hi: "ठीक है। पर ये आख़िरी बार है।" }
  ],
  urgent: [
    { id: "u1", text: "Kaam urgent hai? Hmm. Jaldi khatam karna.", hi: "काम अर्जेंट है? हम्म। जल्दी खत्म करना।" }
  ]
};

// Button labels for each mood.
const MOM_BUTTONS = {
  day: { snooze: "5 min aur, Mummy 🙏", rest: "Okay Mummy, break time ☕" },
  night: { snooze: "Bas 5 min, Mummy 🙏", rest: "Okay Mummy, good night 😴" },
  lastChance: "Theek hai... LAST time 😩"
};

function momFill(template, vars) {
  return template.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));
}

// Pick a line from a list, not the same one as last time, with placeholders filled.
function momPickLine(list, vars, lastId, rnd = Math.random) {
  const choices = list.length > 1 ? list.filter((l) => l.id !== lastId) : list;
  const line = choices[Math.floor(rnd() * choices.length)];
  return { id: line.id, text: momFill(line.text, vars), hi: momFill(line.hi, vars) };
}

// Best voice for Mummy: a Hindi female voice, then any Hindi voice, then
// Indian English, then whatever the browser has. Returns { voice, useHindi }.
function momPickVoice(voices) {
  const lang = (v) => (v.lang || "").toLowerCase().replace("_", "-");
  const female = (v) => v.gender === "female" || /female|kalpana|swara|heera|lekha|google हिन्दी/i.test(v.voiceName || "");
  const hindi = voices.filter((v) => lang(v).startsWith("hi"));
  const indianEnglish = voices.filter((v) => lang(v) === "en-in");
  const voice =
    hindi.find(female) || hindi[0] || indianEnglish.find(female) || indianEnglish[0] || voices.find(female) || voices[0] || null;
  return { voice, useHindi: !!voice && lang(voice).startsWith("hi") };
}

if (typeof module !== "undefined") module.exports = { MOM_LINES, MOM_BUTTONS, momFill, momPickLine, momPickVoice };
