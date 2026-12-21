import Link from "next/link";
import { bookingShop } from "@/modules/bookings/public-context";
import { shopTheme } from "@/lib/format";
import { OfferReview } from "./review";

export const metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
export default async function OfferPage() {
  const shop = await bookingShop();
  return (
    <main
      className="booking-page"
      lang={shop.public_locale}
      style={shopTheme(shop.accent_color)}
    >
      <Link className="booking-brand" href="/">
        {shop.name}
      </Link>
      <h1>
        {shop.public_locale === "pt" ? "A sua marcação" : "Your appointment"}
      </h1>
      <OfferReview locale={shop.public_locale} />
    </main>
  );
}
