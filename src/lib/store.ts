/**
 * Centralized Store & Branch Configuration
 * Configured via VITE_* environment variables so each branch/deployment
 * stays independent with zero hardcoded branch details in UI components.
 */

const env = import.meta.env;

const address1 = (env.VITE_STORE_ADDRESS_1 ?? "").trim();
const address2 = (env.VITE_STORE_ADDRESS_2 ?? "").trim();
const address3 = (env.VITE_STORE_ADDRESS_3 ?? "").trim();
const address4 = (env.VITE_STORE_ADDRESS_4 ?? "Chittoor, Andhra Pradesh").trim();

const addressLines = [address1, address2, address3, address4].filter(Boolean);

export const STORE = {
  name: (env.VITE_STORE_NAME ?? "AromaHut Perfumes").trim(),
  branchName: (env.VITE_BRANCH_NAME ?? "Chittoor Branch").trim(),
  tagline: (env.VITE_STORE_TAGLINE ?? "Oudh and Perfumes").trim(),
  phone: (env.VITE_STORE_PHONE ?? "").trim(),
  gst: (env.VITE_STORE_GST ?? "").trim(),
  address1,
  address2,
  address3,
  address4,
  addressLines,
  addressLineTop: [address1, address2].filter(Boolean).join(", "),
  addressLineBottom: [address3, address4].filter(Boolean).join(", "),
  addressOneLine: addressLines.join(", "),
  brandColor: [139, 94, 60] as [number, number, number],
};
