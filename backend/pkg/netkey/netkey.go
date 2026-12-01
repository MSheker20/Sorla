// Package netkey istemci IP'sini hız sınırı/kilit anahtarına indirger.
package netkey

import (
	"net/netip"
	"strings"
)

// ClientKey IPv4 adresini olduğu gibi, IPv6 adresini /64 önekine indirgenmiş olarak döner
// (tek bir IPv6 abonesi genellikle bütün bir /64'e sahiptir; adres başına anahtar, sınırı
// 2^64 adresle atlatmaya izin verirdi). IPv4-eşlemeli IPv6 IPv4 sayılır. Ayrıştırılamayan
// değer kırpılıp en çok 64 bayt olarak döner.
func ClientKey(ip string) string {
	ip = strings.TrimSpace(ip)
	addr, err := netip.ParseAddr(ip)
	if err != nil {
		if len(ip) > 64 {
			ip = ip[:64]
		}
		return ip
	}
	addr = addr.WithZone("").Unmap()
	if addr.Is4() {
		return addr.String()
	}
	p, err := addr.Prefix(64)
	if err != nil {
		return addr.String()
	}
	return p.String()
}
