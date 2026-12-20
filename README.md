# FOTON — laser tag za telefone

Laser tag u stvarnom svijetu: telefon je oružje, kamera prepoznaje igrače po boji majice ili po isprintanom znaku.
Radi u browseru na Androidu i iPhoneu, bez instalacije.

## Kako se igra
1. Svaki igrač otvori link, upiše ime i klikne **Skeniraj majicu**.
2. Jedan igrač klikne **Napravi sobu** i pošalje link ili kod od 4 slova. Ostali kliknu **Uđi u sobu**.
3. Host bira način igre (svi protiv svih ili timovi), način prepoznavanja i trajanje, pa pokreće meč.
4. Za najtačnije prepoznavanje: otvori **Znakovi za štampu**, isprintaj svoj broj dva puta i zalijepi ga na prsa i leđa.

Najbolje radi kad su svi na istom Wi-Fi-ju ili na hotspotu jednog telefona.
Igrajte samo s ljudima koji znaju da igrate, na sigurnom mjestu bez prolaznika, stepenica i saobraćaja.

## Tehnika
- Prepoznavanje tijela: Google MediaPipe Pose Landmarker (Apache 2.0)
- Znakovi: js-aruco2 (BSD / MIT), 8 znakova iz OpenCV DICT_4X4_1000
- Veza između telefona: PeerJS / WebRTC (MIT), host-telefon je server
- 3D: three.js (MIT)

## 3D modeli (CC BY 4.0)
Pogledaj `models/CREDITS.txt`. Modeli su smanjeni, okrenuti i optimizirani za telefon.

- "Desert Eagle" by ELIZION — https://sketchfab.com/3d-models/desert-eagle-cabde59f5cf24effaf80536e35d04e95
- "Honey Badger" by bagusmars — https://sketchfab.com/3d-models/honey-badger-0328770df6fb4496ace40192b9d3793f
- "AKM | Free Lowpoly" by Vlasov Daniil — https://sketchfab.com/3d-models/akm-free-lowpoly-409c8845a8034f92b860fdff752dc2dc
- "AR-15 style rifle" by Mateusz Woliński — https://sketchfab.com/3d-models/ar-15-style-rifle-50d33435445e439c95e3b36e9d4bd798
- "Remington 870 Shotgun" by Milin Andrei — https://sketchfab.com/3d-models/remington-870-shotgun-6db0ad4764d14eee8f063eea3600071b
- "Modern Sniper Rifle | Free Lowpoly" by Vlasov Daniil — https://sketchfab.com/3d-models/modern-sniper-rifle-free-lowpoly-45c99509f1ee4c2a8c9c3336d3e2ff5a
