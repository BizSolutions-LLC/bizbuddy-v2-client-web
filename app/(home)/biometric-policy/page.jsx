// app/(home)/biometric-policy/page.jsx
// BB-166 — Biometric Data Policy, same layout as the Privacy Policy page.
import BiometricPolicy from "@/components/Home/BiometricPolicy";
import Footer from "@/components/Partial/Footer";

export default function BiometricPolicyPage() {
  return (
    <div className="w-full bg-white">
      <BiometricPolicy />
      <Footer flush />
    </div>
  );
}
