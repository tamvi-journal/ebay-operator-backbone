// The numbers, in one place. Change them here. Rates are fractions of what the buyer pays.
export const RULES=Object.freeze({
  // Money
  fee_rate:0.2055,fixed_fee:0.40,  // eBay fees, counted on the careful side
  ad_rate:0.09,                    // ads are part of the price of every item
  reserve:1.10,                    // set aside per order for returns
  min_profit:5,                    // US$ left after everything
  // Choosing
  min_sold:20,                     // the eBay listing has sold at least this many (lifetime)
  price_min:20,price_min_lingerie:12,price_max:60,
  // Pace of publishing
  max_per_day:10,minutes_between:30,
  // Shelf
  warm_days:5,reprice_every_days:5,reprice_cut:0.05,
  no_view_days:14,no_watcher_days:30,stuck_days:21,
});
