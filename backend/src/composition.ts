import { installLegacySlots } from "./bridges/legacy-slots.ts";
import type { AppDeps } from "./deps.ts";
import { createAccountsModule } from "./modules/accounts/module.ts";
import { createAuctionModule } from "./modules/auction/module.ts";
import { createBookingModule } from "./modules/booking/module.ts";
import { createCollectionModule } from "./modules/collection/module.ts";
import { createMaintenanceModule } from "./modules/maintenance/module.ts";
import { createPublicationModule } from "./modules/publication/module.ts";
import { createTelegramModule } from "./modules/telegram/module.ts";
import type { CoreDeps } from "./shared/application/core-deps.ts";

installLegacySlots();

export function composeApp(core: CoreDeps): AppDeps {
  const accounts = createAccountsModule(core);
  const telegram = createTelegramModule(core);
  const collection = createCollectionModule(core, { accounts: accounts.api });
  const publication = createPublicationModule(core, { collection: collection.api });
  const auction = createAuctionModule(core, { accounts: accounts.api });
  const booking = createBookingModule(core, {
    accounts: accounts.api,
    publication: publication.api,
    telegram: telegram.api,
  });
  const maintenance = createMaintenanceModule(core, {
    accounts: accounts.api,
    auction: auction.api,
    collection: collection.api,
    telegram: telegram.api,
  });
  return {
    ...core,
    apis: {
      accounts: accounts.api,
      auction: auction.api,
      booking: booking.api,
      collection: collection.api,
      maintenance: maintenance.api,
      publication: publication.api,
      telegram: telegram.api,
    },
  };
}
