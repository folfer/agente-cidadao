import { tool } from 'ai';
import * as z from 'zod';
import { type Fetch, getJson } from './http.js';

const CAMARA = 'https://dadosabertos.camara.leg.br/api/v2';
const IBGE = 'https://servicodados.ibge.gov.br/api';
const BRASILAPI = 'https://brasilapi.com.br/api';
const MAX_ITEMS = 50; // keeps tool output (and tokens) bounded

const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'] as const;

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Every tool answers { fonte, dados }: the URL the model must cite, and the data itself. */
const cite = <T>(fonte: string, dados: T) => ({ fonte, dados });

export function createTools(fetchImpl: Fetch = fetch) {
  const get = <T>(url: string) => getJson<T>(fetchImpl, url);

  return {
    camara_legislatura_atual: tool({
      description: 'Legislatura atual da Câmara dos Deputados: número e datas de início e fim.',
      inputSchema: z.object({}),
      execute: async () => {
        const url = `${CAMARA}/legislaturas?ordem=DESC&ordenarPor=id&itens=1`;
        const { dados } = await get<{ dados: { id: number; dataInicio: string; dataFim: string }[] }>(url);
        const [l] = dados;
        return cite(url, { legislatura: l.id, dataInicio: l.dataInicio, dataFim: l.dataFim });
      },
    }),

    camara_buscar_deputados: tool({
      description:
        'Busca deputados federais EM EXERCÍCIO na legislatura atual, por parte do nome parlamentar, UF e/ou sigla do partido. ' +
        'Retorna id, nome parlamentar, partido e UF, e o total encontrado.',
      inputSchema: z
        .object({
          nome: z.string().min(3).max(60).optional().describe('Parte do nome parlamentar, ex.: "Tabata"'),
          siglaUf: z.enum(UFS).optional(),
          siglaPartido: z.string().min(2).max(20).optional().describe('Ex.: "PT", "PL", "PSOL"'),
        })
        .refine((v) => v.nome || v.siglaUf || v.siglaPartido, 'Informe nome, siglaUf ou siglaPartido'),
      execute: async ({ nome, siglaUf, siglaPartido }) => {
        const params = new URLSearchParams({ ordem: 'ASC', ordenarPor: 'nome' });
        if (nome) params.set('nome', nome);
        if (siglaUf) params.set('siglaUf', siglaUf);
        if (siglaPartido) params.set('siglaPartido', siglaPartido.toUpperCase());
        const url = `${CAMARA}/deputados?${params}`;
        type Dep = { id: number; nome: string; siglaPartido: string; siglaUf: string };
        const { dados } = await get<{ dados: Dep[] }>(url);
        return cite(url, {
          total: dados.length,
          deputados: dados.slice(0, MAX_ITEMS).map((d) => ({ id: d.id, nome: d.nome, partido: d.siglaPartido, uf: d.siglaUf })),
        });
      },
    }),

    camara_deputado: tool({
      description: 'Detalhes de um deputado federal pelo id (obtido em camara_buscar_deputados): nome civil, partido, UF, situação, nascimento, escolaridade.',
      inputSchema: z.object({ id: z.number().int().positive() }),
      execute: async ({ id }) => {
        const url = `${CAMARA}/deputados/${id}`;
        type Det = {
          dados: {
            nomeCivil: string; dataNascimento: string | null; municipioNascimento: string | null; ufNascimento: string | null;
            escolaridade: string | null; sexo: string | null;
            ultimoStatus: { nome: string; nomeEleitoral: string; siglaPartido: string; siglaUf: string; situacao: string | null; condicaoEleitoral: string | null; idLegislatura: number };
          };
        };
        const { dados: d } = await get<Det>(url);
        const s = d.ultimoStatus;
        return cite(url, {
          nome: s.nome, nomeEleitoral: s.nomeEleitoral, nomeCivil: d.nomeCivil, partido: s.siglaPartido, uf: s.siglaUf,
          situacao: s.situacao, condicaoEleitoral: s.condicaoEleitoral, legislatura: s.idLegislatura,
          dataNascimento: d.dataNascimento, municipioNascimento: d.municipioNascimento, ufNascimento: d.ufNascimento,
          escolaridade: d.escolaridade, sexo: d.sexo,
        });
      },
    }),

    ibge_estados: tool({
      description: 'Lista as 27 unidades da federação com código IBGE (2 dígitos), sigla, nome e região.',
      inputSchema: z.object({}),
      execute: async () => {
        const url = `${IBGE}/v1/localidades/estados?orderBy=nome`;
        type Uf = { id: number; sigla: string; nome: string; regiao: { nome: string } };
        const ufs = await get<Uf[]>(url);
        return cite(url, ufs.map((u) => ({ codigoIbge: u.id, sigla: u.sigla, nome: u.nome, regiao: u.regiao.nome })));
      },
    }),

    ibge_municipios: tool({
      description:
        'Municípios de uma UF com código IBGE (7 dígitos) e região imediata, e o total de municípios da UF. ' +
        'Use "nome" para filtrar (ignora acentos e maiúsculas).',
      inputSchema: z.object({ uf: z.enum(UFS), nome: z.string().min(2).max(60).optional() }),
      execute: async ({ uf, nome }) => {
        const url = `${IBGE}/v1/localidades/estados/${uf}/municipios?view=nivelado`;
        type Mun = { 'municipio-id': number; 'municipio-nome': string; 'regiao-imediata-nome': string };
        const all = await get<Mun[]>(url);
        const matches = all.filter((m) => !nome || fold(m['municipio-nome']).includes(fold(nome)));
        return cite(url, {
          uf,
          totalNaUf: all.length,
          encontrados: matches.length,
          municipios: matches.slice(0, MAX_ITEMS).map((m) => ({ codigoIbge: m['municipio-id'], nome: m['municipio-nome'], regiaoImediata: m['regiao-imediata-nome'] })),
        });
      },
    }),

    ibge_populacao_censo2022: tool({
      description:
        'População residente no Censo 2022 (IBGE, tabela 4709). Informe o código IBGE: "BR" para o Brasil, 2 dígitos para UF ou 7 dígitos para município.',
      inputSchema: z.object({ codigoIbge: z.string().regex(/^(BR|\d{2}|\d{7})$/, 'Use "BR", 2 ou 7 dígitos') }),
      execute: async ({ codigoIbge }) => {
        const level = codigoIbge === 'BR' ? 'N1[all]' : codigoIbge.length === 2 ? `N3[${codigoIbge}]` : `N6[${codigoIbge}]`;
        const url = `${IBGE}/v3/agregados/4709/periodos/2022/variaveis/93?localidades=${level}`;
        type Agg = { resultados: { series: { localidade: { id: string; nome: string }; serie: Record<string, string> }[] }[] }[];
        const [agg] = await get<Agg>(url);
        const serie = agg?.resultados[0]?.series[0];
        if (!serie) throw new Error(`Sem dados do Censo 2022 para ${codigoIbge}`);
        return cite(url, { localidade: serie.localidade.nome, codigoIbge: serie.localidade.id, ano: 2022, populacao: Number(serie.serie['2022']) });
      },
    }),

    brasilapi_feriados: tool({
      description: 'Feriados nacionais de um ano (1900-2199), com data (AAAA-MM-DD), nome e dia da semana. Não inclui feriados estaduais ou municipais.',
      inputSchema: z.object({ ano: z.number().int().min(1900).max(2199) }),
      execute: async ({ ano }) => {
        const url = `${BRASILAPI}/feriados/v1/${ano}`;
        type Feriado = { date: string; name: string; weekday?: string };
        const feriados = await get<Feriado[]>(url);
        return cite(url, feriados.map((f) => ({ data: f.date, nome: f.name, diaDaSemana: f.weekday })));
      },
    }),

    brasilapi_cep: tool({
      description: 'Endereço de um CEP: UF, cidade, bairro e logradouro.',
      inputSchema: z.object({ cep: z.string().regex(/^\d{5}-?\d{3}$/, 'CEP com 8 dígitos') }),
      execute: async ({ cep }) => {
        const url = `${BRASILAPI}/cep/v2/${cep.replace('-', '')}`;
        type Cep = { cep: string; state: string; city: string; neighborhood?: string; street?: string };
        const c = await get<Cep>(url);
        return cite(url, { cep: c.cep, uf: c.state, cidade: c.city, bairro: c.neighborhood ?? null, logradouro: c.street ?? null });
      },
    }),
  };
}

export type CidadaoTools = ReturnType<typeof createTools>;
