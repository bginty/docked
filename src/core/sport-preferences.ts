import type { CustomerSport } from "./customer-sports";

export type SportPreferences = {
  accountId: string;
  /** Null uses launch defaults. An empty list is an explicit choice. */
  favourites: CustomerSport[] | null;
  selected: CustomerSport | null;
  recent: CustomerSport[];
};

export type SportPreferencePatch = {
  accountId: string;
  favourites?: CustomerSport[];
  previousFavourites?: CustomerSport[] | null;
  selected?: CustomerSport;
  recent?: CustomerSport[];
};
