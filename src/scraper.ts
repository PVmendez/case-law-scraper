import * as fs from 'fs';
import * as path from 'path';
import * as cheerio from 'cheerio';
import { HttpClient } from './client';
import { Parser } from './parser';
import { DocumentMetadata, ScraperConfig, ScraperState } from './types';

export class Scraper {
  private client: HttpClient;
  private config: ScraperConfig;
  private state: ScraperState;
  private currentViewState: string = '';
  private currentFormId: string = 'form';
  private firstPageHtml: string = '';

  constructor(config: ScraperConfig) {
    this.config = config;
    this.client = new HttpClient(config.maxRetries, config.requestDelayMs);
    this.state = {
      currentPage: 1,
      totalDocumentsScraped: 0,
      failedDownloads: [],
    };

    if (!fs.existsSync(config.outputDir)) {
      fs.mkdirSync(config.outputDir, { recursive: true });
    }
    if (!fs.existsSync(config.downloadsDir)) {
      fs.mkdirSync(config.downloadsDir, { recursive: true });
    }
  }

  async initialize(): Promise<void> {
    const resultsUrl = this.config.baseUrl;
    const startUrl = resultsUrl.replace('resultado.xhtml', 'inicio.xhtml');
    console.log(`[Scraper] Initializing session from ${startUrl}...`);

    const initialHtml = await this.client.get<string>(startUrl);
    const initialViewState = Parser.extractViewState(initialHtml);
    const formId = Parser.extractFormId(initialHtml);

    const searchButtonName = Parser.extractSearchButtonId(initialHtml);
    if (!searchButtonName) {
      throw new Error('[Scraper] Could not find the search button in the home page HTML.');
    }
    console.log(`[Scraper] Found search button: "${searchButtonName}"`);

    const $ = cheerio.load(initialHtml);
    const action = $('form').attr('action') || '';
    const postUrl = action.startsWith('http')
      ? action
      : 'https://jurisprudencia.pj.gob.pe' + (action.startsWith('/') ? '' : '/') + action;
    console.log(`[Scraper] Resolved POST URL: ${postUrl}`);

    const query = this.config.searchQuery || 'contrato';
    console.log(`[Scraper] Submitting search query: "${query}"...`);

    const btnBase = searchButtonName.replace(/:\w+$/, '');
    const btnSuffix = searchButtonName.split(':').pop()!;
    const btnIndex = parseInt(btnSuffix.replace('j_idt', ''), 10);

    const formData = new URLSearchParams();
    formData.append(formId, formId);
    formData.append('javax.faces.ViewState', initialViewState);
    formData.append(`${formId}:txtBusqueda`, query);
    formData.append(searchButtonName, searchButtonName);
    formData.append('forward', 'buscar');
    formData.append('busqueda', 'especializada');
    formData.append(`${formId}:tabpanel-value`, 'general');

    formData.append(`${btnBase}:j_idt${btnIndex + 3}`, '21');
    formData.append(`${btnBase}:j_idt${btnIndex + 4}`, 'DESC');
    formData.append(`${btnBase}:j_idt${btnIndex + 5}`, 'Principal');
    formData.append(`${btnBase}:j_idt${btnIndex + 6}`, '1');

    let redirectUrl = '';
    try {
      await this.client.post<string>(postUrl, formData.toString(), {
        maxRedirects: 0,
        headers: {
          'Referer': startUrl,
        }
      });
    } catch (error: any) {
      if (error.response && (error.response.status === 302 || error.response.status === 301)) {
        const location = error.response.headers.location || error.response.headers.Location;
        if (location) {
          redirectUrl = location.replace(/^http:/, 'https:');
          console.log(`[Scraper] Intercepted redirect to: ${location} -> Rewrote to: ${redirectUrl}`);
        }
      } else {
        throw error;
      }
    }

    if (!redirectUrl) {
      throw new Error('[Scraper] Did not receive redirect URL after POSTing search query.');
    }

    this.firstPageHtml = await this.client.get<string>(redirectUrl, {
      headers: {
        'Referer': startUrl,
      }
    });

    this.currentViewState = Parser.extractViewState(this.firstPageHtml);
    this.currentFormId = Parser.extractFormId(this.firstPageHtml);

    const hasResults = this.firstPageHtml.includes('se obtuvieron') || this.firstPageHtml.includes('rf-p');
    console.log(`[Scraper] Search initialized successfully. Has results: ${hasResults}. ViewState: ${this.currentViewState.substring(0, 30)}...`);
  }

  async run(): Promise<void> {
    await this.initialize();

    const allMetadata: DocumentMetadata[] = [];
    let hasMorePages = true;
    let page = 1;

    while (hasMorePages && (!this.config.maxPages || page <= this.config.maxPages)) {
      console.log(`\n--- [Scraper] Scraping Page ${page} ---`);

      let html = '';
      if (page === 1) {
        html = this.firstPageHtml;
      } else {
        html = await this.goToNextPage(page);
      }

      this.currentViewState = Parser.extractViewState(html);
      const pageDocs = Parser.parseDocuments(html);
      console.log(`[Scraper] Found ${pageDocs.length} documents on page ${page}.`);

      if (pageDocs.length === 0) {
        console.log('[Scraper] No more documents found. Stopping.');
        hasMorePages = false;
        break;
      }

      for (const doc of pageDocs) {
        console.log(`[Scraper] Processing Document ID: ${doc.id} | Case Number: ${doc.caseNumber}`);

        if (doc.pdfUrl || doc.downloadActionId) {
          try {
            const filename = `${doc.id}.pdf`;
            const filePath = path.join(this.config.downloadsDir, filename);

            if (doc.pdfUrl) {
              console.log(`[Scraper] Downloading PDF via direct link...`);
              const fileBuffer = await this.client.get<Buffer>(doc.pdfUrl, { responseType: 'arraybuffer' });

              if (fileBuffer.toString('utf-8', 0, 100).includes('<!DOCTYPE html>') || fileBuffer.toString('utf-8', 0, 100).includes('<html')) {
                throw new Error('Server returned HTML instead of PDF binary for direct download.');
              }

              fs.writeFileSync(filePath, fileBuffer);
            } else {
              console.log(`[Scraper] Downloading PDF via JSF POST action...`);
              await this.downloadDocumentPdf(doc.downloadActionId!, filePath);
            }

            doc.pdfFilename = filename;
            console.log(`[Scraper] Successfully downloaded PDF: ${filename}`);
          } catch (error: any) {
            console.error(`[Scraper] Failed to download PDF for ${doc.caseNumber}: ${error.message}`);
            this.state.failedDownloads.push({
              id: doc.id,
              caseNumber: doc.caseNumber,
              actionId: doc.downloadActionId,
              error: error.message,
              retries: 0,
            });
          }
        } else {
          console.warn(`[Scraper] No download options found for caseNumber: ${doc.caseNumber}`);
        }

        allMetadata.push(doc);
        this.state.totalDocumentsScraped++;
      }

      this.saveResults(allMetadata);
      this.saveState();

      page++;
      this.state.currentPage = page;

      await new Promise(resolve => setTimeout(resolve, this.config.requestDelayMs));
    }

    console.log(`\n[Scraper] Completed execution. Scraped ${this.state.totalDocumentsScraped} documents.`);
  }

  private async goToNextPage(pageTarget: number): Promise<string> {
    console.log(`[Scraper] Navigating to page ${pageTarget}...`);

    const formData = new URLSearchParams();
    formData.append(this.currentFormId, this.currentFormId);
    formData.append('javax.faces.ViewState', this.currentViewState);

    formData.append('javax.faces.partial.ajax', 'true');
    formData.append('javax.faces.source', `${this.currentFormId}:data1`);
    formData.append('javax.faces.partial.execute', `${this.currentFormId}:data1`);
    formData.append('javax.faces.partial.render', `${this.currentFormId}:panel ${this.currentFormId}:data1`);
    formData.append(`${this.currentFormId}:data1:page`, String(pageTarget));

    return this.client.post<string>(this.config.baseUrl, formData.toString(), {
      headers: {
        'Faces-Request': 'partial/ajax',
        'Referer': this.config.baseUrl,
      },
    });
  }

  private async downloadDocumentPdf(actionId: string, destPath: string): Promise<void> {
    const formData = new URLSearchParams();
    formData.append(this.currentFormId, this.currentFormId);
    formData.append('javax.faces.ViewState', this.currentViewState);
    formData.append(actionId, actionId);

    const fileBuffer = await this.client.downloadFile(this.config.baseUrl, formData.toString());

    if (fileBuffer.toString('utf-8', 0, 100).includes('<!DOCTYPE html>') || fileBuffer.toString('utf-8', 0, 100).includes('<html')) {
      throw new Error('Server returned HTML page instead of PDF binary. Session might have expired.');
    }

    fs.writeFileSync(destPath, fileBuffer);
  }

  private saveResults(metadata: DocumentMetadata[]): void {
    const filePath = path.join(this.config.outputDir, 'metadata.json');
    fs.writeFileSync(filePath, JSON.stringify(metadata, null, 2), 'utf-8');
  }

  private saveState(): void {
    const filePath = path.join(this.config.outputDir, 'scraper_state.json');
    fs.writeFileSync(filePath, JSON.stringify(this.state, null, 2), 'utf-8');
  }
}
