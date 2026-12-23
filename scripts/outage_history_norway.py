"""Norwegian outage figures, read by hand from NVE/RME's interactive report on 2026-12-23.

The report (Avbrotsstatistikk, page "Fylkesstatistikk", "Langvarige avbrot detaljert") has no file to download, so the
numbers below were copied from the screen. check() tests every copied row against the report's own other columns:
minutes = times x minutes per cut, and energy not supplied adds up to the printed total.
A row: code, county, SAIFI, SAIDI, CAIDI, energy not supplied MWh in announced cuts, the same in unannounced cuts.
"""
YEARS = {
    2025: """50|Trøndelag|3.8|681.3|179.8|537|8202
40|Telemark|2.1|351.8|169.0|101|748
42|Agder|2.3|334.2|142.5|599|1084
18|Nordland|3.3|312.7|94.6|475|1724
15|Møre og Romsdal|2.1|209.9|99.6|318|818
55|Troms|2.2|209.4|95.5|369|726
39|Vestfold|1.4|201.7|143.2|78|588
34|Innlandet|2.9|199.9|69.7|216|1522
56|Finnmark|1.6|178.6|109.0|114|293
46|Vestland|1.7|156.9|91.1|571|1324
33|Buskerud|1.8|114.4|64.5|126|431
31|Østfold|1.8|100.7|57.5|203|318
32|Akershus|1.5|95.9|62.3|384|727
11|Rogaland|2.0|95.8|48.0|310|595
03|Oslo|0.3|30.1|105.0|232|121
|Norway|2.0|211.6|105.2|4633|19222""",
    2024: """18|Nordland|3.4|329.2|95.6|462|3055
56|Finnmark|2.4|265.2|109.5|153|465
55|Troms|2.8|209.3|73.8|222|879
42|Agder|2.0|205.1|100.9|540|579
50|Trøndelag|2.2|140.2|64.9|379|1804
15|Møre og Romsdal|1.9|135.9|70.0|335|3297
34|Innlandet|2.5|104.3|41.1|256|674
46|Vestland|1.5|94.9|62.5|540|701
33|Buskerud|1.7|91.0|54.8|133|335
31|Østfold|1.7|88.2|50.6|1127|364
39|Vestfold|1.3|84.7|64.4|70|325
40|Telemark|1.4|81.1|58.2|80|203
32|Akershus|1.5|77.7|53.3|318|736
11|Rogaland|1.1|73.5|65.4|366|374
03|Oslo|0.5|33.7|66.4|247|194
|Norway|1.7|115.4|66.7|5229|13984""",
    2023: """42|Agder|2.4|305.2|124.7|369|1226
18|Nordland|2.2|166.1|74.0|389|19899
34|Innlandet|2.5|121.6|48.9|234|888
54|Troms og Finnmark|1.6|118.9|74.0|355|474
46|Vestland|1.5|111.0|72.6|742|953
15|Møre og Romsdal|1.7|110.6|63.8|292|424
50|Trøndelag|1.5|102.9|69.8|449|700
11|Rogaland|1.2|88.9|72.2|511|354
38|Vestfold og Telemark|1.4|85.2|62.5|247|450
30|Viken|1.3|76.5|56.8|599|1118
03|Oslo|0.3|26.9|86.3|177|152
|Norway|1.5|106.2|70.7|4364|26638""",
    2022: """18|Nordland|2.8|199.1|72.0|442|786
42|Agder|1.8|145.1|82.6|362|416
50|Trøndelag|1.8|143.2|78.9|354|1256
54|Troms og Finnmark|1.9|126.5|65.7|291|574
15|Møre og Romsdal|1.7|109.6|63.8|241|460
46|Vestland|1.4|99.6|69.6|723|770
34|Innlandet|1.8|93.1|51.3|256|534
30|Viken|1.3|84.0|64.4|871|1318
38|Vestfold og Telemark|1.3|81.6|64.9|286|1790
11|Rogaland|1.4|81.4|58.0|395|386
03|Oslo|0.3|34.4|114.1|223|143
|Norway|1.5|99.2|68.2|4443|8433""",
    2021: """34|Innlandet|3.6|288.6|79.6|282|2532
42|Agder|1.9|175.3|90.5|418|633
54|Troms og Finnmark|1.5|170.9|116.7|576|783
30|Viken|1.8|157.2|85.0|889|2660
18|Nordland|2.5|148.6|60.3|374|1189
38|Vestfold og Telemark|1.6|146.4|90.3|451|1011
15|Møre og Romsdal|1.7|118.7|68.9|765|392
50|Trøndelag|1.4|89.1|62.4|311|658
46|Vestland|1.2|75.9|61.1|459|571
11|Rogaland|1.1|58.2|51.1|314|706
03|Oslo|0.3|30.3|104.2|235|151
|Norway|1.6|128.5|78.0|5074|11286""",
    2020: """18|Nordland|3.9|297.0|76.3|497|1251
34|Innlandet|4.0|245.7|61.9|288|2111
30|Viken|2.7|167.4|62.3|3021|3304
54|Troms og Finnmark|2.0|165.1|81.0|471|898
42|Agder|1.9|158.5|84.9|604|341
15|Møre og Romsdal|1.8|124.5|70.6|239|557
38|Vestfold og Telemark|1.9|123.3|64.0|275|757
50|Trøndelag|1.6|103.2|65.4|297|916
46|Vestland|1.4|86.7|60.0|443|1106
11|Rogaland|1.1|67.1|61.7|803|356
03|Oslo|0.2|18.9|91.5|131|151
|Norway|2.0|133.4|66.7|7068|11747""",
    2019: """04|Hedmark|4.4|246.3|56.3|195|1056
18|Nordland|3.1|235.3|77.0|420|1161
09|Aust-Agder|2.2|186.9|86.5|256|193
20|Finnmark|2.1|149.7|72.7|150|213
10|Vest-Agder|1.8|142.9|78.6|370|179
19|Troms|1.6|134.9|86.9|285|376
14|Sogn og Fjordane|1.7|127.5|76.5|150|202
08|Telemark|2.0|119.6|59.3|148|283
02|Akershus|2.0|109.5|54.4|379|928
05|Oppland|2.5|101.5|40.0|94|429
12|Hordaland|1.7|97.8|58.4|411|983
15|Møre og Romsdal|1.5|94.2|64.0|226|388
07|Vestfold|1.1|90.4|79.3|260|225
50|Trøndelag|1.6|90.2|56.9|377|644
06|Buskerud|1.6|89.1|57.2|174|470
01|Østfold|1.4|73.4|53.6|676|210
11|Rogaland|1.1|68.6|64.0|507|379
03|Oslo|0.4|30.5|85.3|224|196
|Norway|1.7|107.2|63.0|5303|8516""",
}
# NVE report 29/2019, tables 3.1 and 3.2, long cuts, announced and unannounced: year, times, minutes, energy not supplied MWh.
# Table 3.1 could not be read safely for 2013, 2015 and 2017, so the energy is left out there.
OLDER = [(2009, 1.8, 121.7, 12552), (2010, 1.6, 100.8, 11184), (2011, 2.7, 260.8, 37374), (2012, 1.6, 106.2, 11787), (2013, 2.2, 181.2, None),
         (2014, 2.4, 161.1, 16605), (2015, 2.2, 172.8, None), (2016, 1.9, 128.8, 14725), (2017, 1.7, 110.9, None), (2018, 2.3, 166.8, 19703)]


def rows():
    for year, text in sorted(YEARS.items()):
        for line in text.splitlines():
            code, name, times, minutes, per_cut, planned, unplanned = line.split("|")
            yield year, code, name, float(times), float(minutes), float(per_cut), int(planned), int(unplanned)


def check():
    """The copied numbers must agree with each other, within the rounding of the report."""
    for year, _, name, times, minutes, per_cut, _, _ in rows():
        low, high = (times - .05) * (per_cut - .05), (times + .05) * (per_cut + .05)
        if not low - .05 <= minutes <= high + .05:
            raise ValueError(f"{name} {year}: {minutes} minutes does not fit {times} x {per_cut}")
    for year in YEARS:
        part = [r for r in rows() if r[0] == year]
        for column in (6, 7):
            total = next(r[column] for r in part if not r[1])
            if abs(sum(r[column] for r in part if r[1]) - total) > len(part):
                raise ValueError(f"{year}: energy not supplied does not add up to {total}")
