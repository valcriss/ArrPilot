# Admission réseau des instances privées

Ce premier contrôle interne met en œuvre une partie de SEC-006 et SEC-007.
Il ne résout pas de nom, n’ouvre pas de connexion et n’est raccordé à aucun
endpoint. Enregistrer un brouillon n’autorise donc toujours aucune requête.

Une règle fournie par la configuration serveur lie un identifiant d’instance
à l’URL complète (schéma, autorité, port et sous-chemin) et à une liste d’IP
explicitement autorisées. Le premier lot ne couvre que les adresses privées
IPv4 et IPv6 locales uniques, à l’exclusion des plages d’infrastructure
réservées comme celle décrite dans le
[guide Amazon VPC](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-route-tables.html).
HTTP requiert une permission explicite pour
cette règle. Une règle ne se partage pas entre deux instances. Une résolution
vide ou contenant une adresse non approuvée ne produit aucune autorisation.

Le transport, dans un lot distinct, devra appeler le contrôle pour chaque
tentative, se connecter directement à l’une des adresses admises sans la
résoudre à nouveau, et vérifier le pair (adresse et port réels) avant toute
écriture HTTP. En HTTPS, il devra conserver le nom original pour la
vérification du certificat, négocier TLS 1.2 ou 1.3 et transmettre au contrôle
uniquement des observations obtenues sur la connexion vérifiée. Le contrôle
ne constitue pas à lui seul une vérification de certificat. Les connexions
ne doivent pas suivre de redirection ni transférer de clé vers une autre
origine.

La validation de bout en bout avec le transport, les destinations publiques,
les certificats personnalisés et le raccordement des brouillons restent à
faire. Le banc de compatibilité actuel utilise uniquement ses propres
instances isolées et ne passe jamais une adresse issue de l’écran.

## Lecture de statut sur canal vérifié

Le parcours testé en mémoire lie les deux contrôles à une seule connexion :
l’adresse et le port observés, puis l’identité et le niveau TLS annoncés par
l’adaptateur, sont validés avant de demander la clé. Le contrôle est répété
après lecture de la clé et avant toute requête HTTP. La requête se limite à
la lecture du statut de l’instance, sans nouveau choix d’origine. Un refus
n’envoie aucune requête, la connexion est libérée et le tampon de clé est
effacé. Le résultat ne délivre qu’un état et éventuellement la version.

L’adaptateur est simulé dans ces tests. Il reste à raccorder et valider un
vrai transport responsable de la résolution, de la négociation TLS, du
délai, du plafond de réponse et de la fermeture du canal, sans redirection
ni reconnexion. L’écran de brouillons n’utilise pas ce parcours.

### Banc TLS local

`pnpm --filter @arrpilot/server test:arr-tls` (après le build, OpenSSL
disponible) génère une autorité de test et un certificat éphémères. Il
vérifie sur un serveur HTTPS local qu’une autorité absente, un nom erroné
ou un pair inattendu empêche toute lecture de la clé et toute requête HTTP.
Seule la négociation validée permet la lecture de statut au sous-chemin
attendu. Le test fournit sa propre règle de loopback, sans élargir la
politique du serveur. Aucun brouillon, DNS externe ni service réel n’est
utilisé.
