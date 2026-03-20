const FED_CALENDAR_URL =
  "https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm";

export const fetchUpcomingFomcEvent = async (
  now = new Date(),
): Promise<Date | null> => {
  const response = await fetch(FED_CALENDAR_URL, {
    headers: {
      "User-Agent": "Mozilla/5.0",
      Accept: "text/html",
    },
  });

  if (!response.ok) {
    throw new Error(`Unable to load FOMC calendar (${response.status})`);
  }

  const html = await response.text();
  const match = html.match(
    /(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2}-\d{1,2},\s+\d{4}/g,
  );
  if (!match) {
    return null;
  }

  const futureDates = match
    .map((value) => {
      const [monthDay] = value.split("-");
      return new Date(monthDay.replace(",", ""));
    })
    .filter(
      (date) =>
        Number.isFinite(date.getTime()) && date.getTime() >= now.getTime(),
    )
    .sort((left, right) => left.getTime() - right.getTime());

  return futureDates[0] ?? null;
};
