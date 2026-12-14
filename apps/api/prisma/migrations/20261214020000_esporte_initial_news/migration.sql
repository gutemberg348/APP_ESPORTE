INSERT INTO "NewsArticle"
    ("id", "tenantSlug", "title", "summary", "body", "imageUrl", "videoUrl", "publishedAt", "updatedAt")
VALUES
    ('f83606a4-9440-4968-8592-8bd68c70a061', 'nacional-patos',
     'O Esporte também está no seu celular',
     'Conheça o Sócio Esporte, o espaço da torcida para acompanhar o clube, encontrar ingressos e acessar a carteirinha.',
     E'O Sócio Esporte reúne em um só lugar os jogos, a central de ingressos e a loja do Esporte Clube de Patos.\n\nVocê pode consultar a agenda e ler as notícias sem criar uma conta. Para comprar e consultar seus ingressos ou abrir sua carteirinha digital, entre com sua conta pelo botão no topo da Home.',
     '/media/shop/noticia-socio-esporte-d8c535056f.webp', NULL,
     CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('ce4433a0-8958-41b4-8c79-c90244756891', 'nacional-patos',
     'Acompanhe a agenda do Esporte',
     'Veja onde conferir as próximas partidas, com data, horário e estádio quando o clube publicar.',
     E'Abra a aba Início para conferir o próximo jogo publicado pelo clube. Quando houver partida na agenda, você verá o adversário, o estádio e o horário do jogo.\n\nA Central de Ingressos reúne as partidas disponíveis. Abra o jogo para conferir os setores e preços quando a venda estiver liberada.',
     '/media/shop/noticia-agenda-esporte-4daf65cdc2.webp', NULL,
     CURRENT_TIMESTAMP - INTERVAL '1 minute', CURRENT_TIMESTAMP),
    ('4ce65942-7ef5-475c-853d-ec234c35737e', 'nacional-patos',
     'As cores do Esporte na loja do clube',
     'Explore a loja e consulte os modelos, tamanhos e preços das peças disponíveis.',
     E'Na aba Loja, você encontra os produtos publicados pelo clube. Cada página de produto apresenta fotos, preço e as opções de tamanho ou modelo disponíveis.\n\nEntre com sua conta para acompanhar os pedidos. As opções de retirada ou entrega são exibidas conforme a configuração da loja.',
     '/media/shop/noticia-loja-esporte-f2f1f97030.webp', NULL,
     CURRENT_TIMESTAMP - INTERVAL '2 minutes', CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;
