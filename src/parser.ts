import * as cheerio from 'cheerio';
import { DocumentMetadata } from './types';

export class Parser {

  static extractViewState(html: string): string {
    const isAjaxXml = html.includes('<partial-response>');
    const $ = cheerio.load(html, isAjaxXml ? { xmlMode: true } : undefined);
    const viewState = $('input[name="javax.faces.ViewState"]').val();
    if (!viewState) {
      const xmlViewState = $('update[id*="ViewState"]').text();
      if (xmlViewState) {
        return xmlViewState.trim();
      }
      throw new Error('Unable to find javax.faces.ViewState in the page.');
    }
    return String(viewState).trim();
  }

  static extractFormId(html: string): string {
    const $ = cheerio.load(html);
    const form = $('form');
    return form.attr('id') || 'form';
  }

  static extractSearchButtonId(html: string): string | null {
    const $ = cheerio.load(html);
    const btn = $('input[type="image"][src*="btn-buscar"]').first();
    return btn.attr('name') || null;
  }

  static parseDocuments(html: string): DocumentMetadata[] {
    const isAjaxXml = html.includes('<partial-response>');
    let contentToParse = html;
    if (isAjaxXml) {
      const $xmlLoader = cheerio.load(html, { xmlMode: true });
      contentToParse = $xmlLoader('update[id*="panel"]').text();
    }
    const $ = cheerio.load(contentToParse);
    const docs: DocumentMetadata[] = [];

    const cards = $('#formBuscador\\:panel .rf-p, .rf-p').filter((_, el) => {
      const id = $(el).attr('id') || '';
      return id.includes('repeat:');
    });

    cards.each((_, element) => {
      const card = $(element);

      const spans = card.find('.rf-p-hdr span');
      if (spans.length < 2) return;

      const type = $(spans.eq(0)).text().trim();
      const caseNumber = $(spans.eq(1)).text().trim();

      if (!caseNumber) return;

      const details: Record<string, string> = {};
      card.find('.marginb').each((_, el) => {
        const label = $(el).find('.txtbold').text().trim().replace(':', '');
        const value = $(el).find('div').not('.txtbold').text().trim();
        if (label) {
          details[label] = value;
        }
      });

      const court = details['Sala Suprema'] || details['Órgano Jurisdiccional'] || '';
      const resolution = type || details['Tipo Resolución'] || '';
      const subject = details['Pretensión/Delito'] || details['Materia'] || '';
      const resolutionDate = details['Fecha Resolución'] || '';
      const summary = details['Sumilla'] || '';

      let pdfUrl = '';
      const downloadBtn = card.find('a[href*="ServletDescarga"]').first();
      if (downloadBtn.length > 0) {
        const href = downloadBtn.attr('href') || '';
        if (href.startsWith('http')) {
          pdfUrl = href;
        } else {
          pdfUrl = 'https://jurisprudencia.pj.gob.pe' + href;
        }
      }

      let downloadActionId = '';
      const actionBtn = card.find('a[onclick*="mojarra.jsfcljs"]').first();
      if (actionBtn.length > 0) {
        downloadActionId = actionBtn.attr('id') || '';
      }

      const cleanCaseNumber = caseNumber.replace(/[^a-zA-Z0-9-]/g, '_');
      const docId = cleanCaseNumber || `doc_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`;

      docs.push({
        id: docId,
        caseNumber,
        resolution,
        resolutionDate,
        court,
        subject,
        summary,
        pdfUrl,
        downloadActionId,
        scrapedAt: new Date().toISOString(),
      });
    });

    return docs;
  }
}
