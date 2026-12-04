// components/Home/BiometricPolicy.jsx
// BB-166 — Biometric Data Policy. Layout: components/Home/legal/LegalDocument.jsx. Draft: Carlo reviews
// the wording, and a lawyer should review it before it's relied on.
// The one public page allowed to mention punch photos (Carlo, 2026-12-04). It stays general like the
// Privacy Policy: don't describe how features work, image sizes, where files are stored, providers,
// security measures or detection methods, and don't name what makes BizBuddy different.
// Wording (Carlo, 2026-12-04): never say "patients"; the organization using BizBuddy collects the
// information, BizBuddy only stores/processes it as its service provider.
// Revised 2026-12-04 from Carlo's BB-166 text (CCPA added, since most users are in California): photos
// "may count" as biometric under CCPA, no identifiers are created; signatures section (BB-158).
// Facts behind it (check before changing): no face scans, templates or matching; punch photos are plain
// photos viewed by people; storage deletes them after 90 days; device unlock only reopens the saved
// sign-in and the server isn't told; signatures are PNG images only (SignatureField toDataURL) and are
// NOT auto-deleted, so don't promise deletion for them.
// LAST_UPDATED must be the day the page goes live.
import Link from "next/link";
import LegalDocument, { CompanyAddress, LegalList, legalLink } from "@/components/Home/legal/LegalDocument";

const LAST_UPDATED = "December 4, 2026"; // set to the publish date

const SECTIONS = [
  {
    id: "about",
    title: "About this policy",
    body: (
      <>
        <p>
          This policy explains how BizBuddy, provided by BizSolutions LLC (“we”, “our”, “us”), treats biometric
          information. It applies alongside our{" "}
          <Link href="/privacy-policy" className={legalLink}>
            Privacy Policy
          </Link>
          .
        </p>
        <p>
          “Biometric information” here means biometric identifiers and biometric information as defined by laws
          such as the California Consumer Privacy Act (CCPA), the Illinois Biometric Information Privacy Act, and
          similar laws. Examples include a scan of face or hand geometry, a fingerprint, a voiceprint, a retina or
          iris scan, and images from which such an identifier could be extracted.
        </p>
        <p>
          BizBuddy is used by companies and other organizations (“your employer” or “the organization”) to run their
          own time keeping and records. The organization decides which features are used and collects the
          information through them; BizBuddy doesn’t collect it from you directly. We store and process it only on
          the organization’s behalf, as its service provider.
        </p>
      </>
    ),
  },
  {
    id: "biometric-identifiers",
    title: "Biometric identifiers",
    body: (
      <>
        <p>
          BizBuddy doesn’t scan or measure anyone’s face, fingerprint, hand, voice or eyes. It doesn’t create
          faceprints or other templates, and it doesn’t use any biometric information to identify anyone.
        </p>
        <p>
          If you use your phone’s fingerprint or face unlock to open the BizBuddy app, that check happens entirely
          on your phone and only unlocks your saved sign-in. We never receive your fingerprint, your face, or the
          result of the check.
        </p>
      </>
    ),
  },
  {
    id: "photos",
    title: "Photos taken at punches",
    body: (
      <>
        <p>
          If your employer turns on punch photos, a photo is taken when you clock in or out, as your employer’s
          record of that punch. Under some laws, including California’s, a photo of a face can count as biometric
          information, so these photos are handled with the same care. These photos:
        </p>
        <LegalList
          items={[
            "Are taken only while your employer has the feature turned on, and only when you punch.",
            "Are used only as a record of that punch.",
            "Can be seen only by people your employer authorizes to review punches.",
            "Are never used to identify you automatically, and no faceprint or other template is made from them.",
            "Are deleted automatically within 90 days after they’re taken.",
          ]}
        />
      </>
    ),
  },
  {
    id: "signatures",
    title: "Signatures in forms",
    body: (
      <>
        <p>
          An organization’s forms may ask a person it serves, or their representative, to sign on screen. These
          signatures:
        </p>
        <LegalList
          items={[
            "Are kept as a picture of the signature only. How the signature was made, such as pen speed, pressure or timing, isn’t recorded, and signatures aren’t used to identify anyone automatically.",
            "Are kept with the form they belong to, as part of the organization’s records.",
            "Can be seen only by people the organization authorizes to view those forms.",
          ]}
        />
      </>
    ),
  },
  {
    id: "employer",
    title: "The organization’s responsibilities",
    body: (
      <>
        <p>
          The organization that turns on punch photos, signature capture or any similar feature collects that information and is responsible for:
        </p>
        <LegalList
          items={[
            "Telling its employees and the other people involved, in writing, before or when the information is collected, what is collected, why, and for how long, as California law and other applicable laws require.",
            "Getting written consent where the law requires it.",
            "Keeping its own policy for this information that meets the laws that apply to it.",
            "Telling us when it starts or stops using the feature.",
          ]}
        />
        <p>For this information, we act only on the organization’s behalf, as its service provider.</p>
      </>
    ),
  },
  {
    id: "sharing",
    title: "Sharing",
    body: (
      <>
        <p>
          We don’t sell, lease, trade or share these photos or signatures for advertising, and we don’t otherwise
          profit from them. We share them only with:
        </p>
        <LegalList
          items={[
            "The organization that collected them.",
            "Service providers that help us run BizBuddy, who may use them only for that purpose.",
            "Authorities, when the law, a valid warrant or a court order requires it.",
          ]}
        />
      </>
    ),
  },
  {
    id: "security",
    title: "Security",
    body: (
      <p>
        We protect these photos and signatures with reasonable care, in a way that is at least as protective as how
        we handle other sensitive personal information.
      </p>
    ),
  },
  {
    id: "future",
    title: "If this changes",
    body: (
      <p>
        If BizBuddy ever creates or uses biometric identifiers, we’ll update this policy before we do. Where the law
        requires it, we’ll get written consent first. We’ll permanently destroy that information once its purpose has
        been met, or within three years of a person’s last use of BizBuddy, whichever comes first.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: <p>When we change this policy, we’ll update the “Last updated” date at the top of this page.</p>,
  },
  {
    id: "contact",
    title: "Contact us",
    body: (
      <>
        <p>For questions about this policy, contact:</p>
        <CompanyAddress />
      </>
    ),
  },
];

export default function BiometricPolicy() {
  return <LegalDocument title="Biometric Data Policy" lastUpdated={LAST_UPDATED} sections={SECTIONS} />;
}
