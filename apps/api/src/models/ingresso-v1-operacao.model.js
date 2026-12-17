import { assertMatchSchedule, openGateNow } from '../lib/ticket-rules.js';
import { appOccupancy, standardLot } from './match-inventory.js';
import { closeCounterReservation, releaseExpiredCounterOrders } from './counter-reservation.js';
import { captureFinancialPolicy, recordCounterFinancial } from '../lib/ticket-finance.js';
import { serializable } from '../lib/business-rules.js';
import { signTicketV1Token } from '../lib/ingresso-v1-token.js';
import { gateV1Service } from '../services/gate-v1.service.js';
import { db } from '../config/database.js';
import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { createReplay } from '../lib/create-replay.js';

function assertGateWindow(date, open, close) {
  const matchTime = new Date(date).getTime();
  const start = open ? new Date(open).getTime() : matchTime - 2 * 3600000;
  const end = close ? new Date(close).getTime() : matchTime + 4 * 3600000;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) throw new AppError(422, 'INVALID_GATE_WINDOW', 'O fechamento da portaria deve ser posterior à abertura.');
}

async function getTenantId(tx = db) {
  const tenant = await tx.tenant.findUnique({
    where: { slug: env.TENANT_SLUG },
    select: { id: true, active: true },
  });
  if (!tenant?.active) {
    throw new AppError(409, 'TENANT_INACTIVE', 'O clube precisa estar ativo.');
  }
  return tenant.id;
}

async function audit(actorId, action, entityId, details = {}, tx = db) {
  await tx.auditLog.create({ data: { actorId, action, entityId, details } });
}

const canceledTicket = {
  status: 'CANCELADO', assentoId: null, blocoEscolhido: null, fileiraEscolhida: null, assentoEscolhido: null,
};

async function releaseTicketStock(tx, ticket, counter) {
  const stock = { [counter]: { decrement: 1 } };
  await tx.alocacaoSetorPartidaIngressoV1.updateMany({
    where: { id: ticket.alocacaoId, [counter]: { gt: 0 } },
    data: { ...stock, versao: { increment: 1 } },
  });
  if (ticket.loteId) {
    await tx.loteIngressoPartidaV1.updateMany({
      where: { id: ticket.loteId, [counter]: { gt: 0 } },
      data: stock,
    });
  }
}

async function cancelTicketsForDateChange(tx, actorId, partidaId, matchId) {
  const pendingOrders = await tx.pedidoIngressoV1.findMany({
    where: { partidaId, chaveBalcao: { not: null }, statusPagamento: 'PENDENTE' },
  });
  if (pendingOrders.some(order => order.pagbankTentativa)) {
    throw new AppError(409, 'COUNTER_PAYMENT_IN_PROGRESS', 'Conclua ou confira o pagamento em andamento na maquininha antes de cancelar os ingressos. Você também pode mudar a data e manter os ingressos.');
  }
  const now = new Date();
  await tx.gatewayIntent.updateMany({
    where: {
      state: { in: ['QUEUED', 'CREATING', 'PENDING'] },
      cancelRequestedAt: null,
      OR: [
        { counterOrderId: { in: pendingOrders.map(order => order.id) } },
        ...(matchId ? [{ ticket: { matchId, deletedAt: null, status: 'PENDING', payment: null } }] : []),
      ],
    },
    data: { cancelRequestedAt: now, pixPayload: null, pixImage: null, nextAttemptAt: now, wakeVersion: { increment: 1 } },
  });
  for (const order of pendingOrders) {
    await closeCounterReservation(tx, order, 'CANCELADO', actorId);
  }

  const sold = { partidaId, status: 'VENDIDO' };
  const stockByLot = await tx.ingressoV1.groupBy({
    by: ['alocacaoId', 'loteId'],
    where: sold,
    _count: { _all: true },
  });
  const { count: counterTickets } = await tx.ingressoV1.updateMany({
    where: sold,
    data: canceledTicket,
  });
  const stockByAllocation = new Map();
  for (const { alocacaoId, loteId, _count: { _all: quantity } } of stockByLot) {
    stockByAllocation.set(alocacaoId, (stockByAllocation.get(alocacaoId) ?? 0) + quantity);
    if (loteId) await tx.loteIngressoPartidaV1.update({
      where: { id: loteId },
      data: { quantidadeVendida: { decrement: quantity } },
    });
  }
  for (const [id, quantity] of stockByAllocation) {
    await tx.alocacaoSetorPartidaIngressoV1.update({
      where: { id },
      data: { quantidadeVendida: { decrement: quantity }, versao: { increment: 1 } },
    });
  }

  const appTickets = matchId ? await tx.$executeRaw`
    UPDATE "Ticket"
    SET "status" = 'CANCELED', "entryToken" = NULL, "entryVersion" = "entryVersion" + 1,
        "expiresAt" = NULL, "voidedQuantity" = "quantity" - "usedQuantity"
    WHERE "matchId" = ${matchId}::uuid AND "deletedAt" IS NULL AND "status" IN ('PENDING', 'ISSUED')
  ` : 0;
  return { counterReservations: pendingOrders.length, counterTickets, appTickets };
}

function contarFileiras(deFileira, ateFileira) {
  const de = (deFileira || '').trim().toUpperCase();
  const ate = (ateFileira || '').trim().toUpperCase();
  if (!de || !ate) return 0;
  const charA = de.charCodeAt(0);
  const charB = ate.charCodeAt(0);
  if (charA < 65 || charA > 90 || charB < 65 || charB > 90) return 0;
  return Math.max(1, Math.abs(charB - charA) + 1);
}

function listarFileiras(deFileira, ateFileira) {
  const de = (deFileira || 'A').trim().toUpperCase();
  const ate = (ateFileira || de).trim().toUpperCase();
  const qtd = contarFileiras(de, ate);
  if (!qtd) return [];
  const prefixLen = Math.max(1, de.length);
  const startCode = Math.min(de.charCodeAt(0), ate.charCodeAt(0));
  return Array.from({ length: qtd }, (_, index) =>
    String.fromCharCode(startCode + index).repeat(prefixLen)
  );
}

function extrairRegrasNivelDoSetor(setor) {
  const regrasDb = setor?.template?.nivelRegras;
  if (Array.isArray(regrasDb) && regrasDb.length > 0) {
    return regrasDb.map((r) => ({
      nomeNivel: r.nomeNivel,
      blocoInicio: Number(r.blocoInicio),
      blocoFim: Number(r.blocoFim),
      fileiraInicio: r.fileiraInicio,
      fileiraFim: r.fileiraFim,
      cadeirasPorFileira: Number(r.cadeirasPorFileira),
      excecoes: (r.excecoes || []).map((ex) => ({
        numeroBloco: Number(ex.numeroBloco),
        cadeirasPorFileira: Number(ex.cadeirasPorFileira),
      })),
    }));
  }

  const jsonRegras = setor?.configuracaoMalhaAssentos?.niveis_regras;
  if (Array.isArray(jsonRegras) && jsonRegras.length > 0) {
    return jsonRegras.map((r) => ({
      nomeNivel: r.nome_nivel,
      blocoInicio: Number(r.gerador_em_massa?.bloco_inicio || 101),
      blocoFim: Number(r.gerador_em_massa?.bloco_fim || 101),
      fileiraInicio: r.gerador_em_massa?.de_fileira || 'A',
      fileiraFim: r.gerador_em_massa?.ate_fileira || 'Z',
      cadeirasPorFileira: Number(r.gerador_em_massa?.cadeiras_por_fileira || 30),
      excecoes: (r.excecoes || []).map((ex) => ({
        numeroBloco: Number(ex.numero_bloco),
        cadeirasPorFileira: Number(ex.cadeiras_por_fileira),
      })),
    }));
  }

  const legacyNiveis = setor?.configuracaoMalhaAssentos?.niveis_disponiveis;
  if (Array.isArray(legacyNiveis) && legacyNiveis.length > 0) {
    return legacyNiveis.map((n, idx) => {
      const nums = (n.blocos || [])
        .map((b) => {
          const m = /(\d+)/.exec(b.identificador_bloco || '');
          return m ? Number(m[1]) : null;
        })
        .filter((v) => v !== null);
      const firstBloco = n.blocos?.[0];
      const inicio = nums.length > 0 ? Math.min(...nums) : (idx + 1) * 100 + 1;
      const fim = nums.length > 0 ? Math.max(...nums) : inicio;
      return {
        nomeNivel: n.nome_nivel || `Nível ${idx + 1}`,
        blocoInicio: inicio,
        blocoFim: fim,
        fileiraInicio: firstBloco?.regra_fileiras?.de_fileira || 'A',
        fileiraFim: firstBloco?.regra_fileiras?.ate_fileira || 'Z',
        cadeirasPorFileira: Number(firstBloco?.regra_fileiras?.cadeiras_por_fileira || 30),
        excecoes: [],
      };
    });
  }

  return [
    {
      nomeNivel: setor?.nivel || 'Nível 1',
      blocoInicio: 101,
      blocoFim: 101,
      fileiraInicio: 'A',
      fileiraFim: 'Z',
      cadeirasPorFileira: 30,
      excecoes: [],
    },
  ];
}

const templateVendaInclude = {
  estadio: {
    select: { id: true, nome: true, nomePopular: true, cidade: true, estado: true },
  },
  regrasSetor: {
    include: {
      setor: {
        select: {
          id: true,
          nome: true,
          corSetorHex: true,
          tipoTorcida: true,
          numerado: true,
          capacidadeFisica: true,
          capacidadeVendaPadrao: true,
        },
      },
      categorias: { orderBy: { tipoCategoria: 'asc' } },
    },
    orderBy: { setor: { nome: 'asc' } },
  },
  _count: { select: { partidas: true } },
};

const partidaInclude = {
  appMatch: { select: { id: true } },
  estadio: {
    select: {
      id: true,
      ativo: true,
      nome: true,
      nomePopular: true,
      cidade: true,
      estado: true,
      endereco: true,
      bairro: true,
      capacidadeMaxima: true,
      capacidadeOperacionalLaudo: true,
    },
  },
  templateVenda: {
    select: { id: true, nome: true },
  },
  alocacoesSetor: {
    include: {
      setor: {
        include: {
          template: {
            include: {
              nivelRegras: {
                include: { excecoes: { orderBy: { numeroBloco: 'asc' } } },
                orderBy: { blocoInicio: 'asc' },
              },
            },
          },
        },
      },
      lotes: { orderBy: [{ criadoEm: 'asc' }, { id: 'asc' }] },
    },
    orderBy: { setor: { nome: 'asc' } },
  },
  _count: { select: { ingressos: true, pedidos: true } },
};

export const ingressoInclude = {
  partida: {
    include: {
      estadio: {
        select: {
          id: true,
          nome: true,
          nomePopular: true,
          cidade: true,
          estado: true,
          endereco: true,
          bairro: true,
        },
      },
    },
  },
  alocacao: {
    include: {
      setor: {
        select: {
          id: true,
          nome: true,
          corSetorHex: true,
          tipoTorcida: true,
          acessoExterno: true,
          portaoEntrada: true,
          localizacao: true,
          fotoUrl: true,
          numerado: true,
          tipoValidacao: true,
          instrucaoAcomodacao: true,
          avisosObrigatoriosSetor: true,
        },
      },
    },
  },
  lote: true,
  pedido: {
    select: {
      id: true,
      valorTotalCentavos: true,
      metodoBalcao: true,
      _count: { select: { ingressos: true } },
      usuario: { select: { name: true } },
      statusPagamento: true,
      criadoEm: true,
    },
  },
};

export async function issueTicketInTransaction(tx, actorId, input, order) {
  const { partidaId, alocacaoId, loteId, nomeTitular, cpfTitular = null, blocoEscolhido = null, fileiraEscolhida = null, assentoEscolhido = null } = input;
  const tenantId = await getTenantId(tx);
  const alocacao = await tx.alocacaoSetorPartidaIngressoV1.findFirst({
    where: {
      id: alocacaoId,
      partidaId,
      partida: { estadio: { tenantId } },
    },
    include: {
      partida: true,
      setor: {
        include: {
          template: {
            include: {
              nivelRegras: { include: { excecoes: true } },
            },
          },
        },
      },
      lotes: true,
    },
  });
  if (!alocacao) {
    throw new AppError(404, 'ALOCACAO_NAO_ENCONTRADA', 'Setor da partida não encontrado.');
  }

  const appUsed = (await appOccupancy(tx, [alocacaoId])).get(alocacaoId) || 0;
  const saldoSetor =
    alocacao.capacidadeLiberada - alocacao.quantidadeVendida - alocacao.quantidadeReservada - appUsed;
  if (saldoSetor < 1) {
    throw new AppError(409, 'SETOR_ESGOTADO', 'A capacidade liberada deste setor está esgotada.');
  }

  const lote = loteId ? alocacao.lotes.find(l => l.id === loteId) : standardLot(alocacao.lotes) ?? alocacao.lotes.find(l => l.ativo);
  if (!lote) {
    throw new AppError(404, 'LOTE_NAO_ENCONTRADO', 'Lote de ingresso não encontrado para este setor.');
  }
  if (input.expectedPriceCents !== undefined && lote.precoCentavos !== input.expectedPriceCents) {
    throw new AppError(409, 'LOTE_PRECO_ALTERADO', 'O preço do lote mudou. Confira a partida e o valor antes de emitir.');
  }
  if (!lote.ativo || lote.quantidadeVendida + lote.quantidadeReservada + (standardLot(alocacao.lotes)?.id === lote.id ? appUsed : 0) >= lote.quantidadeMaxima) {
    throw new AppError(409, 'LOTE_ESGOTADO', 'A cota deste lote está esgotada.');
  }

  let numBloco = blocoEscolhido !== null && blocoEscolhido !== undefined ? Number(blocoEscolhido) : null;
  let fileiraStr = fileiraEscolhida ? String(fileiraEscolhida).trim().toUpperCase() : null;
  let numAssento =
    assentoEscolhido !== null && assentoEscolhido !== undefined ? Number(assentoEscolhido) : null;

  if (alocacao.setor.numerado) {
    if (!numBloco || !fileiraStr || !numAssento) {
      throw new AppError(
        422,
        'ASSENTO_OBRIGATORIO',
        'Este setor possui assento marcado. Escolha o Bloco, a Fileira e o Número do assento.'
      );
    }

    const regras = extrairRegrasNivelDoSetor(alocacao.setor);
    let blocoValido = null;
    for (const r of regras) {
      const ini = Math.min(r.blocoInicio, r.blocoFim);
      const fim = Math.max(r.blocoInicio, r.blocoFim);
      if (numBloco >= ini && numBloco <= fim) {
        const ex = (r.excecoes || []).find((e) => Number(e.numeroBloco) === numBloco);
        const maxCadeiras = ex ? ex.cadeirasPorFileira : r.cadeirasPorFileira;
        const fileirasValidas = listarFileiras(r.fileiraInicio, r.fileiraFim);
        blocoValido = { maxCadeiras, fileirasValidas };
        break;
      }
    }

    if (!blocoValido) {
      throw new AppError(422, 'BLOCO_INVALIDO', `O Bloco ${numBloco} não pertence às regras deste setor.`);
    }
    if (!blocoValido.fileirasValidas.includes(fileiraStr)) {
      throw new AppError(
        422,
        'FILEIRA_INVALIDA',
        `A fileira ${fileiraStr} não existe no Bloco ${numBloco}.`
      );
    }
    if (numAssento < 1 || numAssento > blocoValido.maxCadeiras) {
      throw new AppError(
        422,
        'ASSENTO_INVALIDO',
        `O assento ${numAssento} excede o limite de ${blocoValido.maxCadeiras} cadeiras da fileira ${fileiraStr} no Bloco ${numBloco}.`
      );
    }

    const ocupado = await tx.ingressoV1.findFirst({
      where: {
        alocacaoId,
        blocoEscolhido: numBloco,
        fileiraEscolhida: fileiraStr,
        assentoEscolhido: numAssento,
        status: { in: ['RESERVADO', 'VENDIDO', 'UTILIZADO'] },
      },
    });
    if (ocupado) {
      throw new AppError(
        409,
        'ASSENTO_JA_OCUPADO',
        `O assento Bloco ${numBloco} · Fileira ${fileiraStr} · Cadeiras ${numAssento} já está ocupado.`
      );
    }
  } else {
    numBloco = null;
    fileiraStr = null;
    numAssento = null;
  }

  const chaveQr = signTicketV1Token({
    partidaId,
    alocacaoId,
    blocoEscolhido: numBloco,
    fileiraEscolhida: fileiraStr,
    assentoEscolhido: numAssento,
    tipoValidacao: alocacao.setor.tipoValidacao || 'QR_CODE_ESTATICO',
  }, env.TICKET_QR_SECRET);

  const reserved = order?.statusPagamento === 'PENDENTE';
  const counter = reserved ? 'quantidadeReservada' : 'quantidadeVendida';
  if (!order && lote.precoCentavos > 0 && !input.metodoBalcao) {
    throw new AppError(422, 'PAYMENT_METHOD_REQUIRED', 'Informe como recebeu o pagamento deste ingresso.');
  }
  const pedido = order || await tx.pedidoIngressoV1.create({
    data: {
      usuarioId: actorId,
      partidaId,
      valorTotalCentavos: lote.precoCentavos,
      statusPagamento: 'PAGO',
      ...(lote.precoCentavos > 0 && {
        metodoBalcao: input.metodoBalcao,
        financialPolicy: await captureFinancialPolicy(tx, 'COUNTER_' + input.metodoBalcao),
      }),
    },
  });

  await tx.alocacaoSetorPartidaIngressoV1.update({
    where: { id: alocacaoId },
    data: {
      [counter]: { increment: 1 },
      versao: { increment: 1 },
    },
  });

  await tx.loteIngressoPartidaV1.update({
    where: { id: lote.id },
    data: { [counter]: { increment: 1 } },
  });

  const createdTicket = await tx.ingressoV1.create({
    data: {
      partidaId,
      alocacaoId,
      loteId: lote.id,
      pedidoId: pedido.id,
      blocoEscolhido: numBloco,
      fileiraEscolhida: fileiraStr,
      assentoEscolhido: numAssento,
      nomeTitular: nomeTitular.trim(),
      cpfTitular: cpfTitular?.trim() || null,
      status: reserved ? 'RESERVADO' : 'VENDIDO',
      chaveQr,
    },
    include: ingressoInclude,
  });

  await audit(
    actorId,
    reserved ? 'INGRESSO_V1_RESERVADO' : 'INGRESSO_V1_EMITIDO',
    createdTicket.id,
    {
      setor: createdTicket.alocacao.setor.nome,
      bloco_escolhido: numBloco,
      fileira_escolhida: fileiraStr,
      assento_escolhido: numAssento,
    },
    tx
  );

  if (!order) await recordCounterFinancial(tx, pedido);
  return createdTicket;
}

export function counterTicketWhere({ partidaId, alocacaoId, status, search }, stadium) {
    const rawCode = search?.replace(/-/g, '');
    const code = /^[a-z0-9]{16}$/i.test(rawCode || '') ? rawCode.match(/.{4}/g).join('-') : search;
    const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(search || '');
    return {
        ...(search && { OR: [
          { nomeTitular: { contains: search, mode: 'insensitive' } },
          { codigoPortaria: { equals: code, mode: 'insensitive' } },
          ...(uuid ? [{ id: search }, { pedidoId: search }] : []),
        ] }),
        partida: { estadio: stadium },
        ...(partidaId ? { partidaId } : {}),
        ...(alocacaoId ? { alocacaoId } : {}),
        ...(status && status !== 'all' ? { status } : {}),
      };
}

export const ingressoV1OperacaoModel = {
  // =========================================================================
  // 1. TEMPLATES DE VENDA
  // =========================================================================
  async listSalesTemplates({ estadioId } = {}) {
    const tenantId = await getTenantId();
    return db.templateVendaIngressoV1.findMany({
      where: {
        estadio: { tenantId },
        ...(estadioId ? { estadioId } : {}),
      },
      include: templateVendaInclude,
      orderBy: [{ criadoEm: 'desc' }],
    });
  },

  async createSalesTemplate(actorId, { estadioId, nome, descricao = '', ativo = true, regrasSetor = [] }) {
    const tenantId = await getTenantId();
    const estadio = await db.estadioIngressoV1.findFirst({
      where: { id: estadioId, tenantId },
      include: { setores: true },
    });
    if (!estadio) {
      throw new AppError(404, 'ESTADIO_NAO_ENCONTRADO', 'Estádio não encontrado.');
    }

    try {
      const created = await db.templateVendaIngressoV1.create({
        data: {
          estadioId,
          nome: nome.trim(),
          descricao: descricao?.trim() || '',
          ativo,
          regrasSetor: {
            create: regrasSetor.map((r) => ({
              setorId: r.setorId,
              capacidadeLiberadaPadrao: r.capacidadeLiberadaPadrao,
              precoBaseCentavos: r.precoBaseCentavos,
              ativo: r.ativo ?? true,
              categorias: {
                create: (r.categorias || []).map((c) => ({
                  nome: c.nome.trim(),
                  tipoCategoria: c.tipoCategoria,
                  percentualDesconto: c.percentualDesconto ?? 0,
                  limiteCota: c.limiteCota ?? null,
                  ativo: c.ativo ?? true,
                })),
              },
            })),
          },
        },
        include: templateVendaInclude,
      });
      await audit(actorId, 'INGRESSO_V1_TEMPLATE_VENDA_CRIADO', created.id, { nome: created.nome });
      return created;
    } catch (error) {
      if (error?.code === 'P2002') {
        throw new AppError(409, 'TEMPLATE_VENDA_DUPLICADO', 'Já existe um template de venda com esse nome para este estádio.');
      }
      throw error;
    }
  },

  async updateSalesTemplate(actorId, { id, nome, descricao, ativo, regrasSetor }) {
    const tenantId = await getTenantId();
    const current = await db.templateVendaIngressoV1.findFirst({
      where: { id, estadio: { tenantId } },
    });
    if (!current) {
      throw new AppError(404, 'TEMPLATE_VENDA_NAO_ENCONTRADO', 'Template de venda não encontrado.');
    }

    const updated = await db.$transaction(async (tx) => {
      if (Array.isArray(regrasSetor)) {
        await tx.regraSetorTemplateIngressoV1.deleteMany({ where: { templateId: id } });
      }
      return tx.templateVendaIngressoV1.update({
        where: { id },
        data: {
          ...(nome !== undefined ? { nome: nome.trim() } : {}),
          ...(descricao !== undefined ? { descricao: descricao?.trim() || '' } : {}),
          ...(ativo !== undefined ? { ativo } : {}),
          ...(Array.isArray(regrasSetor)
            ? {
                regrasSetor: {
                  create: regrasSetor.map((r) => ({
                    setorId: r.setorId,
                    capacidadeLiberadaPadrao: r.capacidadeLiberadaPadrao,
                    precoBaseCentavos: r.precoBaseCentavos,
                    ativo: r.ativo ?? true,
                    categorias: {
                      create: (r.categorias || []).map((c) => ({
                        nome: c.nome.trim(),
                        tipoCategoria: c.tipoCategoria,
                        percentualDesconto: c.percentualDesconto ?? 0,
                        limiteCota: c.limiteCota ?? null,
                        ativo: c.ativo ?? true,
                      })),
                    },
                  })),
                },
              }
            : {}),
        },
        include: templateVendaInclude,
      });
    });

    await audit(actorId, 'INGRESSO_V1_TEMPLATE_VENDA_ATUALIZADO', id, { nome: updated.nome });
    return updated;
  },

  async deleteSalesTemplate(actorId, id) {
    const tenantId = await getTenantId();
    const current = await db.templateVendaIngressoV1.findFirst({
      where: { id, estadio: { tenantId } },
      include: { _count: { select: { partidas: true } } },
    });
    if (!current) {
      throw new AppError(404, 'TEMPLATE_VENDA_NAO_ENCONTRADO', 'Template de venda não encontrado.');
    }
    if (current._count.partidas > 0) {
      throw new AppError(
        409,
        'TEMPLATE_VENDA_EM_USO',
        'Não é possível excluir um template de venda já vinculado a partidas.'
      );
    }
    const deleted = await db.templateVendaIngressoV1.delete({ where: { id } });
    await audit(actorId, 'INGRESSO_V1_TEMPLATE_VENDA_EXCLUIDO', id, { nome: current.nome });
    return deleted;
  },

  // =========================================================================
  // 2. PARTIDAS V1
  // =========================================================================
  async listMatches({ estadioId, status } = {}) {
    const tenantId = await getTenantId();
    const games = await db.partidaIngressoV1.findMany({
      where: {
        estadio: { tenantId },
        ...(estadioId ? { estadioId } : {}),
        ...(status && status !== 'all' ? { status } : {}),
      },
      include: partidaInclude,
      orderBy: [{ dataPartida: 'desc' }],
    });
    const usage = await appOccupancy(db, games.flatMap(game => game.alocacoesSetor.map(a => a.id)));
    return games.map(game => ({ ...game, alocacoesSetor: game.alocacoesSetor.map(a => ({ ...a, ocupadosApp: usage.get(a.id) || 0 })) }));
  },

  async createMatch(
    actorId,
    {
      estadioId,
      templateVendaId = null,
      timeMandante,
      timeVisitante,
      dataPartida,
      inicioVendas = null,
      fimVendas = null,
      status = 'PUBLICADA',
      vendasAtivas = true,
      portariaAtiva = false, portariaAbreEm = null, portariaFechaEm = null,
      alocacoesSetor = [],
    }
  ) {
    assertGateWindow(dataPartida, portariaAbreEm, portariaFechaEm);
    assertMatchSchedule({ startsAt: new Date(dataPartida), salesOpenAt: inicioVendas && new Date(inicioVendas), salesCloseAt: fimVendas && new Date(fimVendas) });
    const tenantId = await getTenantId();
    const estadio = await db.estadioIngressoV1.findFirst({
      where: { id: estadioId, tenantId },
      include: { setores: { where: { ativo: true } } },
    });
    if (!estadio) {
      throw new AppError(404, 'ESTADIO_NAO_ENCONTRADO', 'Estádio não encontrado.');
    }

    let alocacoesInput = alocacoesSetor;
    if ((!alocacoesInput || alocacoesInput.length === 0) && templateVendaId) {
      const tplVenda = await db.templateVendaIngressoV1.findFirst({
        where: { id: templateVendaId, estadioId },
        include: { regrasSetor: { where: { ativo: true }, include: { categorias: { where: { ativo: true } } } } },
      });
      if (tplVenda) {
        alocacoesInput = tplVenda.regrasSetor.map((regra) => ({
          setorId: regra.setorId,
          capacidadeLiberada: regra.capacidadeLiberadaPadrao,
          lotes:
            regra.categorias.length > 0
              ? regra.categorias.map((cat) => ({
                  nome: cat.nome,
                  tipoCategoria: cat.tipoCategoria,
                  precoCentavos: Math.max(
                    0,
                    Math.round((regra.precoBaseCentavos * (100 - (cat.percentualDesconto || 0))) / 100)
                  ),
                  quantidadeMaxima: cat.limiteCota || regra.capacidadeLiberadaPadrao,
                  ativo: true,
                }))
              : [
                  {
                    nome: 'Inteira',
                    tipoCategoria: 'INTEIRA',
                    precoCentavos: regra.precoBaseCentavos,
                    quantidadeMaxima: regra.capacidadeLiberadaPadrao,
                    ativo: true,
                  },
                ],
        }));
      }
    }

    if (!alocacoesInput || alocacoesInput.length === 0) {
      alocacoesInput = estadio.setores.map((s) => {
        const cap = s.capacidadeVendaPadrao || s.capacidadeFisica;
        return {
          setorId: s.id,
          capacidadeLiberada: cap,
          lotes: [
            {
              nome: 'Inteira',
              tipoCategoria: 'INTEIRA',
              precoCentavos: 6000,
              quantidadeMaxima: cap,
              ativo: true,
            },
            {
              nome: 'Meia-Entrada',
              tipoCategoria: 'MEIA',
              precoCentavos: 3000,
              quantidadeMaxima: Math.max(1, Math.floor(cap * 0.4)),
              ativo: true,
            },
          ],
        };
      });
    }

    for (const allocation of alocacoesInput) {
      const sector = estadio.setores.find(item => item.id === allocation.setorId);
      if (!sector || allocation.capacidadeLiberada > sector.capacidadeFisica) throw new AppError(422, 'INVALID_ALLOCATION', 'Confira o setor e sua capacidade neste estádio.');
    }
    return serializable(db, async tx => {
      if (await tx.partidaIngressoV1.findFirst({ where: { estadioId, dataPartida: new Date(dataPartida), status: { not: 'CANCELADA' } }, select: { id: true } })) throw new AppError(409, 'MATCH_TIME_CONFLICT', 'Já existe uma partida neste estádio e horário.');
      const created = await tx.partidaIngressoV1.create({
        data: {
          estadioId,
          templateVendaId: templateVendaId || null,
          timeMandante: timeMandante.trim(),
          timeVisitante: timeVisitante.trim(),
          dataPartida: new Date(dataPartida),
          inicioVendas: inicioVendas ? new Date(inicioVendas) : null,
          fimVendas: fimVendas ? new Date(fimVendas) : null,
          status,
          vendasAtivas,
          portariaAtiva, portariaAbreEm: portariaAbreEm ? new Date(portariaAbreEm) : null, portariaFechaEm: portariaFechaEm ? new Date(portariaFechaEm) : null,
          alocacoesSetor: {
            create: alocacoesInput.map((a) => ({
              setorId: a.setorId,
              capacidadeLiberada: a.capacidadeLiberada,
              lotes: {
                create: (a.lotes || []).map((l) => ({
                  nome: l.nome.trim(),
                  tipoCategoria: l.tipoCategoria,
                  precoCentavos: l.precoCentavos,
                  quantidadeMaxima: l.quantidadeMaxima || a.capacidadeLiberada,
                  ativo: l.ativo ?? true,
                })),
              },
            })),
          },
        },
        include: partidaInclude,
      });

      await tx.$executeRaw`SELECT sync_app_match(${created.id}::uuid)`;
      await audit(actorId, 'INGRESSO_V1_PARTIDA_CRIADA', created.id, {
        jogo: `${created.timeMandante} x ${created.timeVisitante}`,
      }, tx);
      return tx.partidaIngressoV1.findUniqueOrThrow({ where: { id: created.id }, include: partidaInclude });
    });
  },

  async updateMatch(
    actorId,
    {
      id,
      timeMandante,
      timeVisitante,
      dataPartida,
      dateChangeAction,
      inicioVendas,
      fimVendas,
      status,
      vendasAtivas,
      portariaAtiva, portariaAbreEm, portariaFechaEm, abrirPortariaAgora,
      alocacoesSetor,
    },
    client = db
  ) {
    return serializable(client, async (tx) => {
      const tenantId = await getTenantId(tx);
      const current = await tx.partidaIngressoV1.findFirst({
        where: { id, estadio: { tenantId } },
        include: { alocacoesSetor: true, estadio: { select: { ativo: true } } },
      });
      if (!current) {
        throw new AppError(404, 'PARTIDA_NAO_ENCONTRADA', 'Partida não encontrada.');
      }

      if (abrirPortariaAgora) {
        if (!current.estadio.ativo) throw new AppError(409, 'STADIUM_INACTIVE', 'Ative o estádio antes de abrir a portaria.');
        const gate = openGateNow({ published: ['PUBLICADA', 'ESGOTADA'].includes(current.status), startsAt: current.dataPartida, gateCloseAt: current.portariaFechaEm });
        portariaAtiva = gate.entryEnabled;
        portariaAbreEm = gate.gateOpenAt;
      }
      assertGateWindow(dataPartida ?? current.dataPartida, portariaAbreEm === undefined ? current.portariaAbreEm : portariaAbreEm, portariaFechaEm === undefined ? current.portariaFechaEm : portariaFechaEm);

      const scheduleStart = inicioVendas === undefined ? current.inicioVendas : inicioVendas;
      const scheduleEnd = fimVendas === undefined ? current.fimVendas : fimVendas;
      assertMatchSchedule({ startsAt: new Date(dataPartida ?? current.dataPartida), salesOpenAt: scheduleStart && new Date(scheduleStart), salesCloseAt: scheduleEnd && new Date(scheduleEnd) });
      if ((dataPartida || current.status === 'CANCELADA') && (status ?? current.status) !== 'CANCELADA' &&
          await tx.partidaIngressoV1.findFirst({ where: { id: { not: id }, estadioId: current.estadioId, dataPartida: new Date(dataPartida ?? current.dataPartida), status: { not: 'CANCELADA' } } })) {
        throw new AppError(409, 'MATCH_TIME_CONFLICT', 'Já existe uma partida neste estádio e horário.');
      }
      const app = await tx.match.findUnique({ where: { partidaV1Id: id } });
      const dateChanged = dataPartida !== undefined && new Date(dataPartida).getTime() !== current.dataPartida.getTime();
      let canceledTickets;
      if (dateChanged) {
        if (dateChangeAction === 'CANCEL') {
          canceledTickets = await cancelTicketsForDateChange(tx, actorId, id, app?.id);
        } else if (dateChangeAction !== 'KEEP' && (
          await tx.ingressoV1.findFirst({ where: { partidaId: id, status: { in: ['RESERVADO', 'VENDIDO', 'UTILIZADO'] } }, select: { id: true } }) ||
          (app && await tx.ticket.findFirst({ where: { matchId: app.id, deletedAt: null, status: { in: ['PENDING', 'ISSUED', 'USED'] } }, select: { id: true } }))
        )) {
          throw new AppError(409, 'MATCH_HAS_TICKETS', 'Escolha se os ingressos e reservas serão mantidos ou cancelados na mudança de data.');
        }
      }
      if (Array.isArray(alocacoesSetor)) {
        for (const a of alocacoesSetor) {
          const existingAloc = current.alocacoesSetor.find((x) => x.setorId === a.setorId);
          if (existingAloc) {
            const allocation = await tx.alocacaoSetorPartidaIngressoV1.findUniqueOrThrow({ where: { id: existingAloc.id }, include: { lotes: true, setor: true } });
            const used = (await appOccupancy(tx, [allocation.id])).get(allocation.id) || 0;
            if (a.capacidadeLiberada > allocation.setor.capacidadeFisica || a.capacidadeLiberada < used + allocation.quantidadeVendida + allocation.quantidadeReservada) throw new AppError(409, 'INVALID_CAPACITY', 'Confira a capacidade física e os lugares já vendidos ou reservados.');
            await tx.alocacaoSetorPartidaIngressoV1.update({
              where: { id: existingAloc.id },
              data: { capacidadeLiberada: a.capacidadeLiberada },
            });
            if (Array.isArray(a.lotes)) {
              for (const l of a.lotes) {
                if (l.id) {
                  const lot = allocation.lotes.find(item => item.id === l.id);
                  if (!lot) throw new AppError(422, 'INVALID_LOT', 'O lote não pertence a este setor.');
                  if ((l.quantidadeMaxima || a.capacidadeLiberada) < lot.quantidadeVendida + lot.quantidadeReservada + (lot.id === standardLot(allocation.lotes)?.id ? used : 0)) throw new AppError(409, 'INVALID_LOT_CAPACITY', 'A cota precisa comportar as vendas e reservas dos dois canais.');
                  await tx.loteIngressoPartidaV1.update({
                    where: { id: l.id },
                    data: {
                      nome: l.nome.trim(),
                      tipoCategoria: l.tipoCategoria,
                      precoCentavos: l.precoCentavos,
                      quantidadeMaxima: l.quantidadeMaxima || a.capacidadeLiberada,
                      ativo: l.ativo ?? true,
                    },
                  });
                } else {
                  await tx.loteIngressoPartidaV1.create({
                    data: {
                      alocacaoId: existingAloc.id,
                      nome: l.nome.trim(),
                      tipoCategoria: l.tipoCategoria,
                      precoCentavos: l.precoCentavos,
                      quantidadeMaxima: l.quantidadeMaxima || a.capacidadeLiberada,
                      ativo: l.ativo ?? true,
                    },
                  });
                }
              }
            }
          } else {
            if (!await tx.setorEstadioIngressoV1.findFirst({ where: { id: a.setorId, estadioId: current.estadioId, ativo: true, capacidadeFisica: { gte: a.capacidadeLiberada } } })) throw new AppError(422, 'INVALID_ALLOCATION', 'Confira o setor e sua capacidade neste estádio.');
            await tx.alocacaoSetorPartidaIngressoV1.create({
              data: {
                partidaId: id,
                setorId: a.setorId,
                capacidadeLiberada: a.capacidadeLiberada,
                lotes: {
                  create: (a.lotes || []).map((l) => ({
                    nome: l.nome.trim(),
                    tipoCategoria: l.tipoCategoria,
                    precoCentavos: l.precoCentavos,
                    quantidadeMaxima: l.quantidadeMaxima || a.capacidadeLiberada,
                    ativo: l.ativo ?? true,
                  })),
                },
              },
            });
          }
        }
      }

      await tx.partidaIngressoV1.update({
        where: { id },
        data: {
          ...(timeMandante !== undefined ? { timeMandante: timeMandante.trim() } : {}),
          ...(timeVisitante !== undefined ? { timeVisitante: timeVisitante.trim() } : {}),
          ...(dataPartida !== undefined ? { dataPartida: new Date(dataPartida) } : {}),
          ...(inicioVendas !== undefined ? { inicioVendas: inicioVendas ? new Date(inicioVendas) : null } : {}),
          ...(fimVendas !== undefined ? { fimVendas: fimVendas ? new Date(fimVendas) : null } : {}),
          ...(status !== undefined ? { status } : {}),
          ...(vendasAtivas !== undefined ? { vendasAtivas } : {}),
        ...(portariaAtiva !== undefined ? { portariaAtiva } : {}),
        ...(portariaAbreEm !== undefined ? { portariaAbreEm: portariaAbreEm ? new Date(portariaAbreEm) : null } : {}),
        ...(portariaFechaEm !== undefined ? { portariaFechaEm: portariaFechaEm ? new Date(portariaFechaEm) : null } : {}),
        },
        include: partidaInclude,
      });
      const editingCalendar = [timeMandante, timeVisitante, dataPartida, inicioVendas, fimVendas, status, alocacoesSetor].some(value => value !== undefined);
      if (app || editingCalendar) await tx.$executeRaw`SELECT sync_app_match(${id}::uuid)`;
      const updated = await tx.partidaIngressoV1.findUniqueOrThrow({ where: { id }, include: partidaInclude });
      await audit(actorId, 'INGRESSO_V1_PARTIDA_ATUALIZADA', id, {
        jogo: `${updated.timeMandante} x ${updated.timeVisitante}`,
        ...(dateChanged ? { previousDate: current.dataPartida.toISOString(), newDate: updated.dataPartida.toISOString(), dateChangeAction: dateChangeAction ?? null } : {}),
        ...(canceledTickets ? { canceledTickets } : {}),
        ...(portariaAtiva !== undefined ? { portariaAtiva, aberturaImediata: Boolean(abrirPortariaAgora) } : {}),
        ...(vendasAtivas !== undefined ? { vendasAtivas } : {}),
      }, tx);
      return updated;
    });
  },

  async deleteMatch(actorId, id) {
    const tenantId = await getTenantId();
    return serializable(db, async tx => {
      const current = await tx.partidaIngressoV1.findFirst({
        where: { id, estadio: { tenantId } },
        include: { _count: { select: { ingressos: true, pedidos: true } } },
      });
      if (!current) throw new AppError(404, 'PARTIDA_NAO_ENCONTRADA', 'Partida não encontrada.');
      if (current._count.ingressos || current._count.pedidos) {
        throw new AppError(409, 'PARTIDA_COM_INGRESSOS', 'A partida possui pedidos ou ingressos. Encerre as vendas para preservar o histórico.');
      }
      const app = await tx.match.findUnique({ where: { partidaV1Id: id }, include: { _count: { select: { tickets: true, predictions: true } } } });
      if (app && (app._count.tickets || app._count.predictions)) throw new AppError(409, 'PARTIDA_COM_HISTORICO', 'A partida possui histórico no aplicativo. Encerre as vendas para preservá-lo.');
      if (app) await tx.match.delete({ where: { id: app.id } });
      const deleted = await tx.partidaIngressoV1.delete({ where: { id } });
      await audit(actorId, 'INGRESSO_V1_PARTIDA_EXCLUIDA', id, {
        jogo: `${current.timeMandante} x ${current.timeVisitante}`,
      }, tx);
      return deleted;
    });
  },

  // =========================================================================
  // 3. MAPA DE BLOCO EM TEMPO REAL (MATRIZ EM MEMÓRIA + SELECT OCUPADOS)
  // =========================================================================
  async getBlockSeatMap({ alocacaoId, numeroBloco }) {
    const alocacao = await db.alocacaoSetorPartidaIngressoV1.findUnique({
      where: { id: alocacaoId },
      include: {
        setor: {
          include: {
            template: {
              include: {
                nivelRegras: {
                  include: { excecoes: true },
                  orderBy: { blocoInicio: 'asc' },
                },
              },
            },
          },
        },
      },
    });
    if (!alocacao) {
      throw new AppError(404, 'ALOCACAO_NAO_ENCONTRADA', 'Alocação de setor não encontrada.');
    }

    const regras = extrairRegrasNivelDoSetor(alocacao.setor);
    const todosBlocos = [];
    for (const r of regras) {
      const ini = Math.min(r.blocoInicio, r.blocoFim);
      const fim = Math.max(r.blocoInicio, r.blocoFim);
      for (let b = ini; b <= fim; b += 1) {
        const ex = (r.excecoes || []).find((e) => Number(e.numeroBloco) === b);
        const cadeirasPorFileira = ex ? ex.cadeirasPorFileira : r.cadeirasPorFileira;
        const fileiras = listarFileiras(r.fileiraInicio, r.fileiraFim);
        todosBlocos.push({
          numeroBloco: b,
          nomeNivel: r.nomeNivel,
          fileiraInicio: r.fileiraInicio,
          fileiraFim: r.fileiraFim,
          fileiras,
          cadeirasPorFileira,
          capacidadeBloco: fileiras.length * cadeirasPorFileira,
          possuiExcecao: Boolean(ex),
        });
      }
    }

    const targetBloco = numeroBloco
      ? todosBlocos.find((b) => b.numeroBloco === Number(numeroBloco)) || todosBlocos[0]
      : todosBlocos[0];

    if (!targetBloco) {
      return {
        blocosDisponiveis: [],
        blocoSelecionado: null,
        assentosOcupados: [],
      };
    }

    const vendidosNoBloco = await db.ingressoV1.findMany({
      where: {
        alocacaoId,
        blocoEscolhido: targetBloco.numeroBloco,
        status: { in: ['RESERVADO', 'VENDIDO', 'UTILIZADO'] },
      },
      select: {
        fileiraEscolhida: true,
        assentoEscolhido: true,
        status: true,
        nomeTitular: true,
      },
    });

    return {
      blocosDisponiveis: todosBlocos.map((b) => ({
        numeroBloco: b.numeroBloco,
        nomeNivel: b.nomeNivel,
        capacidadeBloco: b.capacidadeBloco,
        cadeirasPorFileira: b.cadeirasPorFileira,
        fileiraInicio: b.fileiraInicio,
        fileiraFim: b.fileiraFim,
        possuiExcecao: b.possuiExcecao,
      })),
      blocoSelecionado: targetBloco,
      assentosOcupados: vendidosNoBloco.map((v) => ({
        fileira: v.fileiraEscolhida,
        assento: v.assentoEscolhido,
        status: v.status,
      })),
    };
  },

  // =========================================================================
  // 4. EMISSÃO E GESTÃO DE INGRESSOS V1
  // =========================================================================
  async listTickets({ partidaId, alocacaoId, status, search } = {}) {
    const tenantId = await getTenantId();
    return db.ingressoV1.findMany({
      where: counterTicketWhere({ partidaId, alocacaoId, status, search }, { tenantId }),
      include: ingressoInclude,
      orderBy: [{ criadoEm: 'desc' }],
      take: 250,
    });
  },

  async issueTicket(actorId, { creationKey, ...input }) {
    await releaseExpiredCounterOrders(db, env.TENANT_SLUG, input.partidaId);
    const replay = createReplay(creationKey, actorId, 'PATINHO_TICKET_CONFIRMED', input);
    const readCreated = (client, id) => client.ingressoV1.findUniqueOrThrow({ where: { id }, include: ingressoInclude });
    return serializable(db, async tx => {
      const previous = await replay?.find(tx);
      if (previous) return readCreated(tx, previous);
      const created = await issueTicketInTransaction(tx, actorId, input);
      if (replay) await tx.auditLog.create({ data: replay.log(created.id, { partidaId: input.partidaId }) });
      return created;
    }).catch(async error => {
      if (error.code === 'P2002' && replay) {
        const previous = await replay.find(db);
        if (previous) return readCreated(db, previous);
      }
      throw error;
    });
  },

  async deleteTicket(actorId, { id, reason }, client = db) {
    return serializable(client, async tx => {
      const tenantId = await getTenantId(tx);
      const ticket = await tx.ingressoV1.findFirst({
        where: { id, partida: { estadio: { tenantId } } },
        include: { pedido: true },
      });
      if (!ticket) throw new AppError(404, 'INGRESSO_NAO_ENCONTRADO', 'Ingresso não encontrado.');
      if (ticket.deletedAt) return { id, deletedAt: ticket.deletedAt };

      const deletedAt = new Date();
      const { pedido, status } = ticket;
      const pendingCounterOrder = status === 'RESERVADO' && pedido?.chaveBalcao && pedido.statusPagamento === 'PENDENTE';
      if (pendingCounterOrder) {
        if (pedido.pagbankTentativa) {
          throw new AppError(409, 'COUNTER_PAYMENT_IN_PROGRESS', 'Conclua ou confira o pagamento na maquininha antes de excluir o ingresso.');
        }
        await tx.gatewayIntent.updateMany({
          where: { counterOrderId: pedido.id, cancelRequestedAt: null, state: { in: ['QUEUED', 'CREATING', 'PENDING'] } },
          data: { cancelRequestedAt: deletedAt, nextAttemptAt: deletedAt, wakeVersion: { increment: 1 }, pixPayload: null, pixImage: null },
        });
        await closeCounterReservation(tx, pedido, 'CANCELADO', actorId);
      } else if (status === 'VENDIDO' || status === 'RESERVADO') {
        await releaseTicketStock(tx, ticket, status === 'VENDIDO' ? 'quantidadeVendida' : 'quantidadeReservada');
      }
      await tx.ingressoV1.update({
        where: { id },
        data: { deletedAt, ...(['VENDIDO', 'RESERVADO'].includes(status) ? canceledTicket : {}) },
      });
      await audit(actorId, 'INGRESSO_V1_EXCLUIDO', id, {
        reason,
        partidaId: ticket.partidaId,
        pedidoId: ticket.pedidoId,
        previousStatus: status,
        seat: { block: ticket.blocoEscolhido, row: ticket.fileiraEscolhida, number: ticket.assentoEscolhido },
      }, tx);
      return { id, deletedAt };
    });
  },

  async cancelTicket(actorId, id) {
    const tenantId = await getTenantId();
    const current = await db.ingressoV1.findFirst({
      where: { id, partida: { estadio: { tenantId } } },
    });
    if (!current || current.deletedAt) {
      throw new AppError(404, 'INGRESSO_NAO_ENCONTRADO', 'Ingresso não encontrado.');
    }
    if (current.status === 'CANCELADO') {
      return db.ingressoV1.findUnique({ where: { id }, include: ingressoInclude });
    }
    if (current.status === 'RESERVADO' && current.pedidoId && await db.pedidoIngressoV1.count({ where: { id: current.pedidoId, chaveBalcao: { not: null } } })) {
      throw new AppError(409, 'COUNTER_PENDING', 'O vendedor pode cancelar esta reserva na bilheteria. Ela também vence automaticamente.');
    }
    if (current.status === 'UTILIZADO') {
      throw new AppError(
        409,
        'INGRESSO_JA_UTILIZADO',
        'Não é possível cancelar um ingresso que já passou na catraca.'
      );
    }

    return db.$transaction(async (tx) => {
      const changed = await tx.ingressoV1.updateMany({
        where: { id, status: current.status, deletedAt: null },
        data: canceledTicket,
      });
      if (!changed.count) {
        const latest = await tx.ingressoV1.findUniqueOrThrow({ where: { id }, include: ingressoInclude });
        if (latest.status === 'CANCELADO') return latest;
        throw new AppError(409, 'INGRESSO_STATUS_ALTERADO', 'O ingresso mudou durante o cancelamento. Confira a entrada registrada.');
      }
      if (current.status === 'VENDIDO' || current.status === 'RESERVADO') {
        await releaseTicketStock(tx, current, current.status === 'VENDIDO' ? 'quantidadeVendida' : 'quantidadeReservada');
      }

      await audit(actorId, 'INGRESSO_V1_CANCELADO', id, { partidaId: current.partidaId }, tx);
      return tx.ingressoV1.findUniqueOrThrow({ where: { id }, include: ingressoInclude });
    });
  },

  // =========================================================================
  // 5. PORTARIA V1 (INSPEÇÃO E VALIDAÇÃO DE ACESSO)
  // =========================================================================
  inspectTicket(actorId, input) { return gateV1Service.inspect(actorId, input); },
  admitTicket(actorId, input) { return gateV1Service.admit(actorId, input); },
};
