import tailwindcss from "@tailwindcss/vite";

// สินค้าใน dev ไม่มีบนหน้าร้านจริง จึงใส่ลิงก์ให้เองเฉพาะ build ที่ใช้ฐานข้อมูล production
const defaultStorefrontUrl =
  process.env.NUXT_PUBLIC_FIRESTORE_DATABASE_ID === "ratchaburi-camera-prod" ? "https://rbcamera2hand.com" : "";

export default defineNuxtConfig({
  compatibilityDate: "2025-07-15",
  devtools: { enabled: true },
  app: {
    head: {
      htmlAttrs: { lang: "th" },
      script: [
        {
          // ตั้งธีมก่อนวาดหน้าแรก กันจอขาววาบ (key ต้องตรงกับ useThemeMode.ts)
          innerHTML:
            'try{if(localStorage.getItem("rbc-theme")==="dark"){var r=document.documentElement;r.setAttribute("data-theme","dark");r.style.colorScheme="dark"}}catch(e){}',
          tagPosition: "head",
          tagPriority: "critical",
        },
      ],
    },
  },
  modules: ["vuetify-nuxt-module", "nuxt-toast"],
  vuetify: {
    moduleOptions: {
      disableVuetifyStyles: true,
    },
    vuetifyOptions: {
      localeMessages: ["th"],
      locale: { locale: "th", fallback: "th" },
      theme: {
        defaultTheme: "light",
        themes: {
          // ค่าสีต้องตรงกับ token ใน app/assets/css/main.css
          light: {
            colors: {
              primary: "#C84A00",
              "primary-darken-1": "#A93E00",
              secondary: "#4A443B",
              error: "#B3261E",
              warning: "#B7791F",
              success: "#2E9A5B",
              info: "#3B7BD0",
              surface: "#FFFFFF",
              background: "#F1F0ED",
              neutral: "#4A443B",
              panel: "#F7F6F3",
              "panel-soft": "#F7F6F3",
            },
          },
          dark: {
            dark: true,
            colors: {
              primary: "#ED7423",
              "on-primary": "#1A0F05",
              "primary-darken-1": "#F59148",
              secondary: "#CFC6B4",
              error: "#EE7468",
              warning: "#F2C76E",
              success: "#4CB877",
              info: "#5B98E6",
              surface: "#1A1612",
              "surface-bright": "#F2ECDF",
              background: "#0F0C09",
              neutral: "#CFC6B4",
              panel: "#221D17",
              "panel-soft": "#221D17",
            },
          },
        },
      },
      defaults: {
        VBtn: {
          rounded: "lg",
        },
        VCard: { rounded: "xl" },
        VTextField: { variant: "outlined", density: "comfortable", rounded: "lg" },
        VSelect: { variant: "outlined", density: "comfortable", rounded: "lg" },
        VTextarea: { variant: "outlined", density: "comfortable", rounded: "lg" },
        VDataTable: {
          density: 'comfortable',
        },
      },
    },
  },
  toast: {
    settings: {
      position: "bottomCenter",
      timeout: 3500,
    },
  },
  vite: {
    plugins: [tailwindcss() as never],
  },
  css: ["vuetify/styles", "~/assets/css/main.css"],
  runtimeConfig: {
    public: {
      firebaseApiKey: process.env.NUXT_PUBLIC_FIREBASE_API_KEY,
      firebaseAuthDomain: process.env.NUXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
      firebaseProjectId: process.env.NUXT_PUBLIC_FIREBASE_PROJECT_ID,
      firebaseStorageBucket: process.env.NUXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
      firebaseStorageBucketProd:
        process.env.NUXT_PUBLIC_FIREBASE_STORAGE_BUCKET_PROD || process.env.NUXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
      firebaseStorageBucketDev:
        process.env.NUXT_PUBLIC_FIREBASE_STORAGE_BUCKET_DEV || process.env.NUXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
      firebaseMessagingSenderId: process.env.NUXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
      firebaseAppId: process.env.NUXT_PUBLIC_FIREBASE_APP_ID,
      firebaseMeasurementId: process.env.NUXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
      firestoreDatabaseId: process.env.NUXT_PUBLIC_FIRESTORE_DATABASE_ID || "",
      // ที่อยู่หน้าร้าน ใช้ต่อเป็นลิงก์ในข้อความโพสต์ ว่างไว้ = ไม่ใส่ลิงก์
      storefrontUrl: process.env.NUXT_PUBLIC_STOREFRONT_URL || defaultStorefrontUrl,
    },
  },
});
