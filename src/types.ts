export interface DocumentMetadata {
  id: string;
  caseNumber: string;
  resolution?: string;
  resolutionDate?: string;
  court?: string;
  rapporteur?: string;
  subject?: string;
  summary?: string;
  pdfUrl?: string;
  downloadActionId?: string;
  pdfFilename?: string;
  scrapedAt: string;
}

export interface ScraperState {
  currentPage: number;
  totalDocumentsScraped: number;
  failedDownloads: Array<{
    id: string;
    caseNumber: string;
    actionId?: string;
    error: string;
    retries: number;
  }>;
}

export interface ScraperConfig {
  baseUrl: string;
  outputDir: string;
  downloadsDir: string;
  maxPages?: number;
  requestDelayMs: number;
  maxRetries: number;
  searchQuery?: string;
}
