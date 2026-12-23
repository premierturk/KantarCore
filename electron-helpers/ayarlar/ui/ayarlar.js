var app = angular.module("myApp", []);
var ipcRenderer = require("electron").ipcRenderer;
app.controller("myCtrl", function ($scope) {
  $scope.kantarConfig = { cameras: [] };

  ipcRenderer.on("config", (event, data) => {
    console.log("Gelen config:", data);
    $scope.kantarConfig = data || {};
    if (!$scope.kantarConfig.cameras || !Array.isArray($scope.kantarConfig.cameras)) {
      $scope.kantarConfig.cameras = [];
    }
    setTimeout(() => {
      $scope.$apply();
    }, 0);
  });

  ipcRenderer.on("template-reset-success", () => {
    alert("Şablon başarıyla varsayılan haline sıfırlandı!");
  });

  $scope.addCamera = function () {
    if (!$scope.kantarConfig) {
      $scope.kantarConfig = {};
    }
    if (!$scope.kantarConfig.cameras || !Array.isArray($scope.kantarConfig.cameras)) {
      $scope.kantarConfig.cameras = [];
    }
    $scope.kantarConfig.cameras.push({ name: "", url: "" });
  };

  $scope.removeCamera = function (index) {
    if ($scope.kantarConfig && Array.isArray($scope.kantarConfig.cameras)) {
      $scope.kantarConfig.cameras.splice(index, 1);
    }
  };

  $scope.save = function () {
    // İG-K23: döküm isteği zaman aşımı; boş = 45 sn, değer verilirse 15–180 sn.
    var zaman = $scope.kantarConfig.dokumZamanAsimiSn;
    if (zaman === null || zaman === undefined || zaman === "") {
      delete $scope.kantarConfig.dokumZamanAsimiSn;
    } else if (!(Number(zaman) >= 15 && Number(zaman) <= 180)) {
      alert("Döküm zaman aşımı 15 ile 180 saniye arasında olmalıdır (boş bırakılırsa 45 sn).");
      return;
    }
    if (
      ($scope.kantarConfig.reader || $scope.kantarConfig.antenseriport) &&
      $scope.kantarConfig.antenTip != "hopland"
    ) {
      alert(
        "ReaderApp veya ReaderAppSerialPort seçili ise anten tipi HOPLAND olmak zorundadır !"
      );
    } else {
      ipcRenderer.send("kantarConfig", $scope.kantarConfig);
      window.close();
    }
  };

  $scope.openTemplate = function () {
    ipcRenderer.send("open-template");
  };

  $scope.resetTemplate = function () {
    if (confirm("Fiş şablonunu varsayılan haline sıfırlamak istediğinize emin misiniz? Yapılan tüm özel değişiklikler kaybolacaktır.")) {
      ipcRenderer.send("reset-template");
    }
  };

  $scope.restart = function () {
    ipcRenderer.send("antenRestart");
  };
});

