import axios, { AxiosInstance, AxiosRequestConfig } from 'axios';
import { wrapper } from 'axios-cookiejar-support';
import { CookieJar } from 'tough-cookie';

export class HttpClient {
  private client: AxiosInstance;
  private jar: CookieJar;
  private maxRetries: number;
  private requestDelayMs: number;

  constructor(maxRetries = 5, requestDelayMs = 1500) {
    this.jar = new CookieJar();
    this.maxRetries = maxRetries;
    this.requestDelayMs = requestDelayMs;

    this.client = wrapper(
      axios.create({
        jar: this.jar,
        withCredentials: true,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
          'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
          'Connection': 'keep-alive',
          'Upgrade-Insecure-Requests': '1',
          'Sec-Fetch-Dest': 'document',
          'Sec-Fetch-Mode': 'navigate',
          'Sec-Fetch-Site': 'same-origin',
          'Sec-Fetch-User': '?1',
        },
      })
    );
  }

  private async sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async request<T>(config: AxiosRequestConfig): Promise<T> {
    let attempt = 0;
    let delay = 1000;

    while (attempt <= this.maxRetries) {
      try {
        if (this.requestDelayMs > 0) {
          await this.sleep(this.requestDelayMs);
        }

        const response = await this.client.request<T>(config);
        return response.data;
      } catch (error: any) {
        attempt++;
        const status = error.response?.status;
        const isRateLimit = status === 429;

        console.warn(`[HTTP] Request to ${config.url} failed with status ${status || 'network error'}. Attempt ${attempt}/${this.maxRetries}`);

        if (attempt > this.maxRetries || status === 302 || status === 301) {
          throw error;
        }

        if (isRateLimit) {
          const jitter = Math.random() * 200;
          const currentDelay = delay * Math.pow(2, attempt) + jitter;
          console.log(`[HTTP 429] Rate limit hit. Backing off for ${Math.round(currentDelay)}ms before retrying...`);
          await this.sleep(currentDelay);
          continue;
        }

        await this.sleep(1000 * attempt);
      }
    }

    throw new Error(`Request failed after maximum retries`);
  }

  async get<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
    return this.request<T>({ ...config, method: 'GET', url });
  }

  async post<T>(url: string, data: any, config?: AxiosRequestConfig): Promise<T> {
    return this.request<T>({
      ...config,
      method: 'POST',
      url,
      data,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        ...config?.headers,
      },
    });
  }

  async downloadFile(url: string, data: any | null, config?: AxiosRequestConfig): Promise<Buffer> {
    const requestConfig: AxiosRequestConfig = {
      ...config,
      url,
      method: data ? 'POST' : 'GET',
      data,
      responseType: 'arraybuffer',
    };

    if (data) {
      requestConfig.headers = {
        'Content-Type': 'application/x-www-form-urlencoded',
        ...config?.headers,
      };
    }

    return this.request<Buffer>(requestConfig);
  }
}
