import { textForRequest } from "@/actions/pageLanguage";
import { siteAddress } from "@/actions/siteAddress";
import PhoneIcon from "@/components/PhoneIcon";
import ShareActions from "@/components/ShareActions";
import SiteQr from "@/components/SiteQr";

/** The site's address, to show or send to someone. Nothing about who shares it goes along. */
export default async function SharePage() {
  const [uiText, address] = await Promise.all([textForRequest(), siteAddress()]);
  return (
    <div className="ph-route share-page">
      <h1 className="text-lg font-semibold ph-route-title"><span className="phone-only ph-icon-box"><PhoneIcon name="gift" /></span>{uiText("Share Money OS")}</h1>
      <div className="card share-code">
        <SiteQr address={address} label={uiText("QR code with this site's address")} />
        <strong>{uiText("Point a camera to open it")}</strong>
        <p>{uiText("It goes straight to the Money OS page.")}</p>
        <p translate="no" className="break-all">{address.replace(/^https?:\/\//, "")}</p>
      </div>
      <ShareActions address={address} />
      <p className="text-sm text-[var(--muted)] text-center">{uiText("Only the address is shared. Your data does not go with it.")}</p>
    </div>
  );
}
