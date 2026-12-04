// lib/contactRequest.js
//
// BB-131: account requests that the BizBuddy team handles by hand (plan changes, company deletion)
// go through the website's Contact us endpoint (POST /api/public/contact, BB-145) instead of
// self-service. If it can't be sent, mailtoHref gives a pre-filled email with the right subject.
import { CONTACT } from "@/components/Home/landing/content";

export const CONTACT_EMAIL = CONTACT.email;

export const mailtoHref = (subject, body) =>
  `mailto:${CONTACT.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

// startedAt: when the person opened the form (the endpoint rejects messages sent "too fast")
export async function sendContactRequest({ name, email, company, subject, body, startedAt }) {
  const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/api/public/contact`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: name || "Company admin",
      email,
      phone: "",
      company: company || "",
      teamSize: "",
      // The endpoint has no subject field, so the subject leads the message
      message: `${subject}\n\n${body}`,
      website: "", // honeypot: always empty from a real person
      startedAt,
      elapsedMs: Date.now() - startedAt,
    }),
  });
  if (!res.ok) throw new Error(String(res.status));
}
