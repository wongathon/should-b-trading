interface ServerlessResponse {
  setHeader: (name: string, value: string) => void;
  status: (statusCode: number) => ServerlessResponse;
  json: (body: unknown) => void;
}

export default function handler(
  _request: unknown,
  response: ServerlessResponse,
) {
  response.setHeader("Cache-Control", "no-store");
  response.status(200).json({
    ok: true,
    timestamp: new Date().toISOString(),
  });
}
