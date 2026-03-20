import { getDashboardData } from "../server/marketDataService.js";
import { TradingMode } from "../shared/types.js";

interface ServerlessRequest {
  query?: Record<string, string | string[] | undefined>;
  url?: string;
}

interface ServerlessResponse {
  setHeader: (name: string, value: string) => void;
  status: (statusCode: number) => ServerlessResponse;
  json: (body: unknown) => void;
}

const resolveMode = (request: ServerlessRequest): TradingMode => {
  const queryMode = request.query?.mode;
  if (queryMode === "day") {
    return "day";
  }

  if (Array.isArray(queryMode) && queryMode[0] === "day") {
    return "day";
  }

  if (request.url) {
    const url = new URL(request.url, "https://should-i-be-trading.vercel.app");
    if (url.searchParams.get("mode") === "day") {
      return "day";
    }
  }

  return "swing";
};

export default async function handler(
  request: ServerlessRequest,
  response: ServerlessResponse,
) {
  response.setHeader("Cache-Control", "s-maxage=30, stale-while-revalidate=30");

  try {
    const data = await getDashboardData(resolveMode(request));
    response.status(200).json(data);
  } catch (error) {
    response.status(500).json({
      error: error instanceof Error ? error.message : "Unexpected server error",
    });
  }
}
