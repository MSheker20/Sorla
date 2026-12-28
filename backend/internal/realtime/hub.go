// Package realtime bellek içi SSE hub'ıdır (tek replica, PC §7.5). Olaylar veri taşımaz:
// yalnızca `changed {"v":n}` ve `revoked {"reason":"revoked"}` (PC §7.1, §7.3).
package realtime

import (
	"errors"
	"sync"
	"time"

	"github.com/google/uuid"
)

// Varsayılan değerler PC §7.3, §7.4 ve §4.9'dan gelir.
const (
	DefaultCoalesce = 150 * time.Millisecond
	DefaultPing     = 20 * time.Second
	DefaultLifetime = 10 * time.Minute
	// DefaultMaxStreams 64 MB'lık web konteynerinin taşıyabildiği kadardır (1000 akışta ~34 MB, 2000'de sınırda).
	DefaultMaxStreams  = 1000
	DefaultMaxPerToken = 3
	// DefaultMaxPerGame oyun başına yarışmacı akışıdır: 100 grup ya da 40 grup × 5 cihaz rahat sığar.
	DefaultMaxPerGame = 300
	DefaultBuffer     = 16
	DefaultHostGrace  = 15 * time.Second
)

// Olay türleri.
const (
	KindChanged = "changed"
	KindRevoked = "revoked"
)

// Role akışın sahibidir.
type Role int

// Roller.
const (
	RoleHost Role = iota + 1
	RoleDisplay
	RolePlayer
)

var (
	// ErrStreamLimit genel ya da oyun başına akış sınırı aşıldı (503 stream_limit).
	ErrStreamLimit = errors.New("realtime: stream limit")
	// ErrClosed hub kapandı (graceful shutdown).
	ErrClosed = errors.New("realtime: hub closed")
)

// Event abone kanalına giden olaydır. Yalnızca tür ve sürüm taşır; oturum verisi asla.
type Event struct {
	Kind string
	V    int64
}

// Config hub ayarlarıdır; sıfır alanlar varsayılanı alır.
type Config struct {
	Coalesce    time.Duration // cevap kabullerinin birleştirme penceresi
	Ping        time.Duration // `: ping` aralığı (aynı tikte belirteç yeniden doğrulanır)
	Lifetime    time.Duration // akış ömrü; sonunda sunucu kapatır
	MaxStreams  int           // tüm API'de eşzamanlı akış
	MaxPerToken int           // belirteç başına eşzamanlı akış; aşılınca en eski kapanır
	MaxPerGame  int           // oyun başına eşzamanlı yarışmacı akışı
	Buffer      int           // abone kanal arabelleği; dolarsa akış kapanır
	HostGrace   time.Duration // host akışı 0'a düştükten sonra host_connected=false için bekleme
	Now         func() time.Time
}

func (c Config) withDefaults() Config {
	if c.Coalesce <= 0 {
		c.Coalesce = DefaultCoalesce
	}
	if c.Ping <= 0 {
		c.Ping = DefaultPing
	}
	if c.Lifetime <= 0 {
		c.Lifetime = DefaultLifetime
	}
	if c.MaxStreams <= 0 {
		c.MaxStreams = DefaultMaxStreams
	}
	if c.MaxPerToken <= 0 {
		c.MaxPerToken = DefaultMaxPerToken
	}
	if c.MaxPerGame <= 0 {
		c.MaxPerGame = DefaultMaxPerGame
	}
	if c.Buffer <= 0 {
		c.Buffer = DefaultBuffer
	}
	if c.HostGrace <= 0 {
		c.HostGrace = DefaultHostGrace
	}
	if c.Now == nil {
		c.Now = time.Now
	}
	return c
}

// SubscribeRequest abonelik isteğidir.
type SubscribeRequest struct {
	GameID uuid.UUID
	Role   Role
	Key    string    // belirteç kimliği ("h:<host oturumu>", "p:<cihaz>", "d:<anahtar>")
	TeamID uuid.UUID // yalnızca player (kod döndürmede grup iptali)
	V      int64     // abonenin bildiği güncel rev (kanalın son v'sini besler)
}

// Subscriber tek bir SSE akışıdır. Events kanalı yalnızca hub tarafından kapatılır.
type Subscriber struct {
	seq    uint64
	comp   uuid.UUID
	role   Role
	key    string
	team   uuid.UUID
	ch     chan Event
	closed bool // hub mutex'i altında
}

// Events hub'ın olay kanalıdır; kapanırsa akış bitmelidir (iptal, yavaş istemci, kapanış).
func (s *Subscriber) Events() <-chan Event { return s.ch }

// channel yarışma başına abonelik kümesi ve birleştirme durumudur.
type channel struct {
	subs    map[*Subscriber]struct{}
	lastV   int64
	pending bool
	// pendingAll ve pendingTeams bekleyen pencerenin alıcılarıdır: host ve display her zaman alır,
	// yarışmacılar yalnız pencere herkese açıksa ya da kendi grubu değiştiyse.
	pendingAll   bool
	pendingTeams map[uuid.UUID]struct{}
	flush        *time.Timer
	hosts        int
	players      int
	hostLost     time.Time // host sayısı 0'a düştüğü an (sıfırsa hub açılışı esas alınır)
	hostTimer    *time.Timer
	// flushGen/hostGen etkin zamanlayıcının kuşağıdır. time.Timer.Stop, tetiklenip mutex'i bekleyen
	// geri çağrıyı durduramaz; kuşak eşleşmeyen (bayat) geri çağrı hiçbir şey yapmaz. Değerler hub
	// genelinde tekildir (kanal silinip yeniden kurulsa da eski geri çağrı yeni kanala eşleşmez).
	flushGen uint64
	hostGen  uint64
	// sessions bu kanala kayıtlı oturumlardır (Hub.sessions girdileri). Kanal silinince o girdiler de
	// silinir: oturum önbelleğinin ömrü kanalın ömrüne bağlıdır, böylece harita sınırsız büyümez.
	sessions map[uuid.UUID]struct{}
}

// Hub yarışma kanallarına abonelikleri tutar ve olayları bloklamadan dağıtır.
// Mutex yalnızca abonelik haritası ve kanal durumunu korur (CODING_RULES §3.4); tutulurken
// bloklayan gönderim, log ve DB çağrısı yapılmaz.
type Hub struct {
	cfg     Config
	started time.Time

	mu       sync.Mutex
	closed   bool
	seq      uint64
	gen      uint64 // zamanlayıcı kuşağı sayacı
	total    int
	players  int // yarışmacı akışları (total içinde)
	channels map[uuid.UUID]*channel
	// sessions oturum → yarışma ve son görülen version (birleştirme kararı için). Yalnızca kanalı
	// (abonesi, bekleyen penceresi ya da host toleransı) olan yarışmaların oturumlarını tutar; kanal
	// gcLocked ile silinince ilgili girdiler de silinir.
	sessions map[uuid.UUID]sessionInfo
}

type sessionInfo struct {
	comp    uuid.UUID
	version int64
}

// NewHub hub üretir.
func NewHub(cfg Config) *Hub {
	cfg = cfg.withDefaults()
	return &Hub{cfg: cfg, started: cfg.Now(), channels: map[uuid.UUID]*channel{}, sessions: map[uuid.UUID]sessionInfo{}}
}

// Config etkin ayarları döner.
func (h *Hub) Config() Config { return h.cfg }

func (h *Hub) channelLocked(comp uuid.UUID) *channel {
	c := h.channels[comp]
	if c == nil {
		c = &channel{subs: map[*Subscriber]struct{}{}, sessions: map[uuid.UUID]struct{}{}}
		h.channels[comp] = c
	}
	return c
}

// gcLocked boş ve bekleyen işi olmayan kanalı (ve ona bağlı oturum önbelleği girdilerini) siler.
// Host toleransı sürerken kanal yaşar; tolerans dolunca hostGraceExpired buradan geçer.
func (h *Hub) gcLocked(comp uuid.UUID, c *channel) {
	if len(c.subs) == 0 && !c.pending && c.hostTimer == nil {
		delete(h.channels, comp)
		h.forgetSessionsLocked(c)
	}
}

// forgetSessionsLocked kanala kayıtlı oturumları hub önbelleğinden çıkarır. Kayıp yalnızca bir sonraki
// olayın "ilk görülen" sayılıp anında gitmesine yol açar (birleştirme kaçar, olay kaçmaz).
func (h *Hub) forgetSessionsLocked(c *channel) {
	for sid := range c.sessions {
		delete(h.sessions, sid)
	}
	c.sessions = nil
}

// Subscribe akışı kaydeder. Genel sınır aşılırsa ErrStreamLimit, hub kapandıysa ErrClosed.
// Aynı belirteçle sınırı aşan yeni akış en eski akışı kapatır (PC §7.4). Dönen v, abonenin ilk
// `changed` olayında göndereceği güncel değerdir.
func (h *Hub) Subscribe(req SubscribeRequest) (*Subscriber, int64, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed {
		return nil, 0, ErrClosed
	}
	// Eleme kanal alımından ÖNCE yapılır: kapanan akış kanalın son abonesiyse dropLocked→gcLocked
	// kanalı siler; kanal önce alınsaydı yeni abone haritadan düşmüş kanala eklenir ve hiçbir olay
	// almazdı. Mutex boyunca tutulduğundan eleme ile kanal alımı arasında başka gc olamaz.
	// Genel sınır elemeden SONRA denetlenir: sınıra dayanmışken aynı belirteçle yeniden bağlanma
	// en eski akışı eleyerek yer açar. Eleme yalnızca same ≥ MaxPerToken iken olur ve en az bir yer
	// açtığından, eleme yapılıp ardından ErrStreamLimit dönülmesi (boşuna akış kapatma) mümkün değildir.
	if req.Key != "" {
		var same []*Subscriber
		for _, ch := range h.channels {
			for s := range ch.subs {
				if s.key == req.Key {
					same = append(same, s)
				}
			}
		}
		for len(same) >= h.cfg.MaxPerToken {
			oldest := 0
			for i, s := range same {
				if s.seq < same[oldest].seq {
					oldest = i
				}
			}
			h.dropLocked(same[oldest])
			same = append(same[:oldest], same[oldest+1:]...)
		}
	}
	if h.total >= h.cfg.MaxStreams {
		return nil, 0, ErrStreamLimit
	}
	if req.Role == RolePlayer {
		// Son %10 host ve display'e ayrılır: yarışmacı akışları havuzu doldurup sahneyi düşüremez.
		if h.players >= h.cfg.MaxStreams-h.cfg.MaxStreams/10 {
			return nil, 0, ErrStreamLimit
		}
		if c := h.channels[req.GameID]; c != nil && c.players >= h.cfg.MaxPerGame {
			return nil, 0, ErrStreamLimit
		}
	}
	c := h.channelLocked(req.GameID)
	h.seq++
	s := &Subscriber{seq: h.seq, comp: req.GameID, role: req.Role, key: req.Key, team: req.TeamID,
		ch: make(chan Event, h.cfg.Buffer)}
	c.subs[s] = struct{}{}
	h.total++
	if s.role == RolePlayer {
		c.players++
		h.players++
	}
	if req.V > c.lastV {
		c.lastV = req.V
	}
	if s.role == RoleHost {
		c.hosts++
		if c.hosts == 1 {
			if c.hostTimer != nil {
				c.hostTimer.Stop()
				c.hostTimer = nil
				c.hostGen = 0
			}
			// Host geldi: display/play host_connected'ı tazelesin (PC §4.9 "anında true").
			h.broadcastLocked(c, Event{Kind: KindChanged, V: c.lastV}, s)
			return s, c.lastV, nil
		}
	}
	h.notifyHostsLocked(c, s)
	return s, c.lastV, nil
}

// Unsubscribe akışı kaldırır (istemci koptu ya da akış bitti). Birden çok kez çağrılabilir.
func (h *Hub) Unsubscribe(s *Subscriber) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.dropLocked(s)
}

// dropLocked aboneyi haritadan çıkarır ve kanalını kapatır (tek sefer; sahibi hub).
func (h *Hub) dropLocked(s *Subscriber) {
	if s.closed {
		return
	}
	s.closed = true
	close(s.ch)
	h.total--
	if s.role == RolePlayer {
		h.players--
	}
	c := h.channels[s.comp]
	if c == nil {
		return
	}
	delete(c.subs, s)
	if s.role == RolePlayer {
		c.players--
	}
	if !h.closed {
		h.notifyHostsLocked(c, s)
	}
	if s.role == RoleHost {
		c.hosts--
		if c.hosts == 0 && !h.closed {
			c.hostLost = h.cfg.Now()
			comp := s.comp
			if c.hostTimer != nil {
				c.hostTimer.Stop()
			}
			h.gen++
			gen := h.gen
			c.hostGen = gen
			c.hostTimer = time.AfterFunc(h.cfg.HostGrace, func() { h.hostGraceExpired(comp, gen) })
		}
	}
	h.gcLocked(s.comp, c)
}

// hostGraceExpired host 15 sn boyunca bağlanmadıysa display/play'e `changed` gönderir.
// gen, zamanlayıcı kurulduğundaki kuşaktır; arada host gelip yeniden kopmuşsa geri çağrı bayattır.
func (h *Hub) hostGraceExpired(comp uuid.UUID, gen uint64) {
	h.mu.Lock()
	defer h.mu.Unlock()
	c := h.channels[comp]
	if h.closed || c == nil || c.hostTimer == nil || c.hostGen != gen {
		return
	}
	c.hostTimer = nil
	c.hostGen = 0
	if c.hosts == 0 {
		h.broadcastLocked(c, Event{Kind: KindChanged, V: c.lastV}, nil)
	}
	h.gcLocked(comp, c)
}

// notifyHostsLocked host/display akışı gelip gidince diğer host akışlarına `changed` gönderir:
// HostState.display_connected ve host_devices[].connected yalnızca bağlantıdan türer, sürüm değişmez.
// Player akışları bu olayı tetiklemez (grup listesi zaten durum değişikliğiyle yayılır).
func (h *Hub) notifyHostsLocked(c *channel, changed *Subscriber) {
	if changed.role != RoleDisplay && changed.role != RoleHost {
		return
	}
	for s := range c.subs {
		if s == changed || s.role != RoleHost || s.closed {
			continue
		}
		select {
		case s.ch <- Event{Kind: KindChanged, V: c.lastV}:
		default:
			h.dropLocked(s)
		}
	}
}

// broadcastLocked olayı kanaldaki abonelere bloklamadan iletir; arabelleği dolu abone kapatılır.
func (h *Hub) broadcastLocked(c *channel, ev Event, skip *Subscriber) {
	for s := range c.subs {
		if s == skip {
			continue
		}
		select {
		case s.ch <- ev:
		default:
			h.dropLocked(s)
		}
	}
}

// PublishStaff oyunun yalnız host ve display akışlarına `changed` gönderir.
func (h *Hub) PublishStaff(comp uuid.UUID) {
	h.mu.Lock()
	defer h.mu.Unlock()
	c := h.channels[comp]
	if h.closed || c == nil {
		return
	}
	for s := range c.subs {
		if s.role == RolePlayer {
			continue
		}
		select {
		case s.ch <- Event{Kind: KindChanged, V: c.lastV}:
		default:
			h.dropLocked(s)
		}
	}
}

// Publish yarışma kanalına `changed` gönderir. immediate=false ise olay birleştirme penceresine
// girer ve pencere sonunda son v ile tek olay gider; true ise bekleyen pencere iptal edilip anında gider.
func (h *Hub) Publish(comp uuid.UUID, v int64, immediate bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.publishLocked(comp, v, immediate, uuid.Nil)
}

// publishLocked team verilirse (uuid.Nil değilse) birleştirilen olay yarışmacılardan yalnız o gruba gider;
// anında giden olay herkese gider.
func (h *Hub) publishLocked(comp uuid.UUID, v int64, immediate bool, team uuid.UUID) {
	if h.closed {
		return
	}
	c := h.channels[comp]
	if c == nil {
		// Abonesi yok: olay kimseye gitmez; yeni abone güncel v'yi kendi ilk olayında alır.
		return
	}
	if v > c.lastV {
		c.lastV = v
	}
	if immediate {
		if c.flush != nil {
			c.flush.Stop()
			c.flush = nil
		}
		c.flushGen = 0
		c.pending, c.pendingAll, c.pendingTeams = false, false, nil
		h.broadcastLocked(c, Event{Kind: KindChanged, V: c.lastV}, nil)
		return
	}
	if team == uuid.Nil {
		c.pendingAll = true
	} else {
		if c.pendingTeams == nil {
			c.pendingTeams = map[uuid.UUID]struct{}{}
		}
		c.pendingTeams[team] = struct{}{}
	}
	if c.pending {
		return
	}
	c.pending = true
	h.gen++
	gen := h.gen
	c.flushGen = gen
	c.flush = time.AfterFunc(h.cfg.Coalesce, func() { h.flushPending(comp, gen) })
}

// flushPending birleştirme penceresini kapatır. gen eşleşmezse geri çağrı bayattır (pencere anında
// bir yayınla iptal edilip yenisi açılmış): yeni pencere erken boşaltılmaz.
func (h *Hub) flushPending(comp uuid.UUID, gen uint64) {
	h.mu.Lock()
	defer h.mu.Unlock()
	c := h.channels[comp]
	if h.closed || c == nil || !c.pending || c.flushGen != gen {
		return
	}
	all, teams := c.pendingAll, c.pendingTeams
	c.pending, c.pendingAll, c.pendingTeams = false, false, nil
	c.flush = nil
	c.flushGen = 0
	for s := range c.subs {
		if _, own := teams[s.team]; s.role == RolePlayer && !all && !own {
			continue
		}
		select {
		case s.ch <- Event{Kind: KindChanged, V: c.lastV}:
		default:
			h.dropLocked(s)
		}
	}
	h.gcLocked(comp, c)
}

// SessionChanged oturum değişikliğini herkese yayınlar. version önceki görülen değerden büyükse (durum
// geçişi, ayar, puan olayı) olay anında gider; yalnızca rev artmışsa birleştirilir (PC §7.3).
func (h *Hub) SessionChanged(comp, sessionID uuid.UUID, rev, version int64) {
	h.sessionChanged(comp, sessionID, uuid.Nil, rev, version)
}

// TeamAnswered bir grubun cevabı değişince yayınlar: host, display ve yalnız o grubun telefonları alır.
// Öteki grupların durumu değişmez; onları da uyandırmak her cevapta bütün telefonlara durum çektirirdi.
// version önceki görülenden büyükse araya bir geçiş girmiştir, olay anında herkese gider.
func (h *Hub) TeamAnswered(comp, sessionID, team uuid.UUID, rev, version int64) {
	h.sessionChanged(comp, sessionID, team, rev, version)
}

func (h *Hub) sessionChanged(comp, sessionID, team uuid.UUID, rev, version int64) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed {
		return
	}
	c := h.channels[comp]
	if c == nil {
		// Abonesi yok: olay kimseye gitmez ve önbelleğe alınmaz (harita kanalsız büyümesin).
		return
	}
	prev, seen := h.sessions[sessionID]
	immediate := !seen || version > prev.version
	if seen && prev.version > version {
		version = prev.version
	}
	h.rememberLocked(c, sessionID, sessionInfo{comp: comp, version: version})
	h.publishLocked(comp, rev, immediate, team)
}

// rememberLocked oturumu hub önbelleğine ve kanalın oturum kümesine yazar.
func (h *Hub) rememberLocked(c *channel, sessionID uuid.UUID, si sessionInfo) {
	h.sessions[sessionID] = si
	c.sessions[sessionID] = struct{}{}
}

// SessionGame önbellekteki oturum → yarışma eşlemesini döner.
func (h *Hub) SessionGame(sessionID uuid.UUID) (uuid.UUID, bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	si, ok := h.sessions[sessionID]
	return si.comp, ok
}

// RememberSession oturum → yarışma eşlemesini önbelleğe alır (version bilinmiyorsa 0). Yarışmanın
// kanalı yoksa (abonesi kalmamış) önbelleğe alınmaz; çağıran bir sonraki seferde yine DB'den okur.
func (h *Hub) RememberSession(sessionID, comp uuid.UUID) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed {
		return
	}
	c := h.channels[comp]
	if c == nil {
		return
	}
	if _, ok := h.sessions[sessionID]; !ok {
		h.rememberLocked(c, sessionID, sessionInfo{comp: comp})
	}
}

// HostConnected yarışmanın host akışı varsa ya da son host akışı HostGrace'ten daha kısa süre önce
// kapandıysa true döner (PC §4.9). Hub açılışı da "son kopuş" sayılır (yeniden başlatmada titreme olmasın).
func (h *Hub) HostConnected(comp uuid.UUID) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	lost := h.started
	if c := h.channels[comp]; c != nil {
		if c.hosts > 0 {
			return true
		}
		if c.hostLost.After(lost) {
			lost = c.hostLost
		}
	}
	return h.cfg.Now().Sub(lost) < h.cfg.HostGrace
}

// KeyConnected belirteç anahtarıyla açık en az bir akış varsa true döner (HostState.host_devices).
func (h *Hub) KeyConnected(key string) bool {
	return h.anyWhere(func(s *Subscriber) bool { return s.key == key })
}

// RoleConnected oyunda verilen rolde açık akış varsa true döner (HostState.display_connected).
func (h *Hub) RoleConnected(comp uuid.UUID, role Role) bool {
	return h.anyWhere(func(s *Subscriber) bool { return s.comp == comp && s.role == role })
}

func (h *Hub) anyWhere(match func(*Subscriber) bool) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, c := range h.channels {
		for s := range c.subs {
			if match(s) {
				return true
			}
		}
	}
	return false
}

// Revoke belirteci kullanan tüm akışlara `revoked` gönderir ve onları kapatır.
func (h *Hub) Revoke(key string) {
	h.revokeWhere(func(s *Subscriber) bool { return s.key == key })
}

// RevokeTeam grubun tüm player akışlarını iptal eder (kod döndürme, PC E25).
func (h *Hub) RevokeTeam(teamID uuid.UUID) {
	h.revokeWhere(func(s *Subscriber) bool { return s.role == RolePlayer && s.team == teamID })
}

func (h *Hub) revokeWhere(match func(*Subscriber) bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, c := range h.channels {
		for s := range c.subs {
			if !match(s) {
				continue
			}
			select {
			case s.ch <- Event{Kind: KindRevoked}:
			default:
				// Arabellek dolu: olay gitmez, akış yine kapanır; istemci yeniden bağlanınca 401 alır.
			}
			h.dropLocked(s)
		}
	}
}

// Streams etkin akış sayısını döner.
func (h *Hub) Streams() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.total
}

// Close tüm akışları kapatır ve zamanlayıcıları durdurur (graceful shutdown). Sonraki abonelikler
// ErrClosed alır. Birden çok kez çağrılabilir.
func (h *Hub) Close() {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.closed {
		return
	}
	h.closed = true
	for comp, c := range h.channels {
		if c.flush != nil {
			c.flush.Stop()
		}
		if c.hostTimer != nil {
			c.hostTimer.Stop()
		}
		for s := range c.subs {
			s.closed = true
			close(s.ch)
		}
		delete(h.channels, comp)
	}
	h.sessions = map[uuid.UUID]sessionInfo{}
	h.total, h.players = 0, 0
}
